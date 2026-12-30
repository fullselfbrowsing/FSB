---
phase: 75-catalog-migration-and-p0-repairs
status: human_needed
---

# Recipe cohorts and confirmed catalog repairs

This phase selected 278 fixture-parity reads across 26 cohorts, including 131 HTTP recipes and 147 fixed page actions. The HTTP cohorts include Bitbucket, CircleCI, Confluence, Datadog, Jira, and Vercel. Jira and Confluence bind to the selected Atlassian tenant. Disabling a cohort restores its legacy handlers. Reproducibility, bound requests, error envelopes, optional arguments, rollback and Asana pagination pass in extension validation. [Current migration coverage](../79-handler-retirement-and-final-coverage-audit/79-VERIFICATION.md)

The New Relic POST read uses a fixed named query, same-origin transport, and the existing consent gate. Modified query or origin combinations remain blocked. The guarded-write evidence gate passes with zero unrecorded activations.

Previously retired Microsoft and Cloudflare endpoints remain unavailable. Retool uses an approved active tenant origin. Local regression fixtures cover false successes in Ticketmaster, social and travel reads, LinkedIn, and CockroachDB. Twenty-seven misattributed commerce descriptors now identify FSB as their source. Thirty-nine handler entries return an unavailable outcome before transport, including those commerce entries, unsupported ClickUp session routes, and Ticketmaster orders.

Target product details require the requested TCIN, and both Target reads have FSB provenance. The former Threads post and Twilio project-info routes return an unavailable outcome before transport. The Threads policy also covers the current domain. Supabase log reads reject an HTTP 200 error envelope while keeping valid empty results. [Meta domain migration](https://about.fb.com/news/2025/04/new-features-threads-web-experience/) · [Twilio Console account information](https://help.twilio.com/articles/55716118489243)

MIG-01 awaits the final browser transport checks. MIG-02 remains open where the audit identified suspected private API and host issues requiring evidence, including Tinder, Spotify, Teams, Google Docs and the private Meticulous and Terraform routes.
