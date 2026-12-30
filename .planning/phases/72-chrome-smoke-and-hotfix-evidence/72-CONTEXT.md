# Phase 72 Chrome smoke and hotfix evidence

**Status** Ready for planning
**Mode** Autonomous
**Date** 2026-12-10

<domain>

Build a repeatable browser baseline, carry the A–K read hotfixes onto the current base, and report the real evidence for each check.

</domain>

<decisions>

- Use a disposable Chrome profile for automated public reads. Run the extension's production invocation path against the selected tab.
- Keep the runner limited to reviewed reads in a tracked smoke inventory. Page content and account arguments stay out of evidence files.
- Preserve the original hotfix branch. Port its source changes separately and enforce Stack Overflow's same-origin fetch policy before a redirect request.
- Record account-dependent checks as pending when an approved session or input is unavailable.

</decisions>

<code_context>

Use the package script, the existing Chrome test launch pattern, and the capability dispatch route. The audit inventory and hotfix summary are linked from .planning/research/SUMMARY.md.

</code_context>
