---
phase: 74-compiler-parity-and-two-read-pilot
plan: 02
status: human_needed
requirements-completed: []
---

# Pilot routes and pagination checks

Wikipedia and Jira route through v3 with a legacy handler available for rollback. Asana project listing is a second fixture-tested option for the account-backed pilot. Its read uses the original offset returned on page one and asserts that page two returned a different project through the recipe route.

The packaged Chrome runner supports both signed-in options. Synthetic checks cover cursor binding, duplicate records, incorrect origins, expired sessions, and output redaction. Live testing is deferred by request. Earlier Wikipedia browser evidence remains in the ledger under its original build.
