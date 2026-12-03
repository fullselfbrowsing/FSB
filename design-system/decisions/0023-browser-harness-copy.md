# 0023. Introduce FSB as the browser harness for an AI agent

- Status: Accepted
- Date: 2026-12-02

## Context and problem statement

A reader arriving from GitHub, npm, the Chrome Web Store, or the showcase can already have an AI client and a signed-in browser profile.

## Considered options

The existing introductions cover extension setup and agent setup together. A shorter entry point can lead with connecting the reader’s current agent and link the side-panel workflow separately.

## Decision outcome

Lead public introductions with the connection between the reader’s agent and its browser. Demonstrate one task with an answer the reader can inspect on the page. Keep install commands selectable and describe the standalone side panel in its own guide. Put capability-specific permissions, confirmations, and diagnostics beside the operation they affect.

## Consequences

The quick starts share a checkable first task. Package-specific installation, release compatibility, and runtime details have dedicated guides.

## Evidence

[GitHub quick start](../../README.md) · [MCP quick start](../../mcp/README.md) · [Agents walkthrough](../../showcase/angular/src/app/pages/agents/agents-page.component.html)
