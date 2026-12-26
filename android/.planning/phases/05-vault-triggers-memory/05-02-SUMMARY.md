---
phase: 05-vault-triggers-memory
plan: 02
subsystem: observation
one_liner: Phone watches evaluate foreground accessibility changes and retain sanitized package task outcomes.
requirements-completed: [RD-TRIGGERS, RD-MEMORY, TOOL-A19, TOOL-A20, TOOL-A21, TOOL-A22, TOOL-D22, TOOL-D31, TOOL-D32]
---

# Phase 5 Plan 2

Both phone MCP surfaces accept a detached live-observe watch. A scoped locator resolves to a unique Android resource or platform node ID. The service evaluates accessibility changes for the watched foreground package and returns status without screen values. Watches can be stopped, queried, listed, rearmed, and expired.

The package memory file keeps fixed-vocabulary action summaries and task outcomes. Searches are package scoped and use keyword overlap plus recency. The store is bounded at 500 entries and eight MiB. Twelve package guides are available through the existing site-guide tool.

Commit `9dfb83d` includes both features, the test coverage, and the TypeScript fixes needed for the standard MCP build. The Android suite, MCP and relay tests, forbidden flag scan, and repo boundary passed. Live Android observation remains a device check.
