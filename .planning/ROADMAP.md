# Roadmap for FSB

## Milestones

- **v1.4.0 Verified App APIs** — Phases 72–79, in progress.
- **v1.3.0 Extension multilingual UI** — Phases 66–71 passed. [Archived roadmap](milestones/v1.3.0-ROADMAP.md)
- **v0.9.91 MCP Clients as Providers** — Paused with human UAT pending. [Archived roadmap](milestones/v0.9.91-ROADMAP.md)
- **v1.2.0 Showcase i18n Completeness** — Shipped. [Archived roadmap](milestones/v1.2.0-ROADMAP.md)
- **v1.1.0 T1 App Execution Expansion** — Shipped. [Archived roadmap](milestones/v1.1.0-ROADMAP.md)
- **v1.0.0 Full App Catalog (OpenTabs Parity)** — Shipped. [Archived roadmap](milestones/v1.0.0-ROADMAP.md)

## Current Milestone: v1.4.0 Verified App APIs

Make direct reads reliable enough to advertise from evidence. Build the recipe path and move cohorts that pass automated parity. Run the live pilot, account checks, and recurring smoke in the final verification pass.

## Phases

- [x] **Phase 72: Chrome smoke and hotfix evidence** - Establish the browser baseline and review the hotfixes.
- [x] **Phase 73: Recipe runtime and typed outcomes** - Add the shared execution and readiness contract.
- [ ] **Phase 74: Compiler parity and two-read pilot** - Verify one public and one signed-in paginated recipe.
- [ ] **Phase 75: Catalog migration and P0 repairs** - Move the first eligible cohort and disposition confirmed defects.
- [x] **Phase 76: Opt-in observation and drift recovery** - Record bounded local evidence for approved reads.
- [ ] **Phase 77: Account-backed reads and browser fallback** - Extend proven reads to additional apps.
- [ ] **Phase 78: Recurring smoke and spec checks** - Detect regressions in CI and scheduled runs.
- [ ] **Phase 79: Handler retirement and final coverage audit** - Retire proven replacements and account for the full catalog.

## Phase Details

### Phase 72: Chrome smoke and hotfix evidence
**Goal**: A packaged extension can run a reproducible browser read and produce a dated result per operation.
**Depends on**: Nothing in this milestone
**Requirements**: SMOKE-01, SMOKE-02, SMOKE-03
**Success Criteria**:
1. A public read runs through `invoke_capability` in Chrome and produces a redacted, build-scoped record. Node smoke and fixture evidence are identifiable by source.
2. Reconcile the local A–K hotfix branch against the current base. Enforce the Stack Overflow redirect restriction before requests to a new origin, or keep the read unavailable, then record its browser result or blocker.
3. Verify the Supabase source filter, Sentry workflows, Bitbucket workspaces and both code-search pages, Jira's second page, Instacart order details, and Datadog filters where accounts are authorized and available. Record unresolved checks explicitly.

### Phase 73: Recipe runtime and typed outcomes
**Goal**: Recipes and handlers share bounded execution, typed errors, and evidence-derived readiness.
**Depends on**: Phase 72
**Requirements**: RUN-01, RUN-02, RUN-03, RUN-04
**Success Criteria**:
1. Existing recipes and handlers still resolve. A new recipe can bind a structured request and a paginated read using the validated bundled grammar.
2. Tests cover byte limits, timeout, approved host rules, redirect enforcement, and the allowed response headers. Rate limits, login failures, and server errors reach callers with distinct outcomes.
3. Search and readiness give the same result for a verified read, a callable read awaiting evidence, and a blocked or guarded operation.

### Phase 74: Compiler parity and two-read pilot
**Goal**: Prove that a recipe can replace a handler for a real public read and a paginated account-backed read.
**Depends on**: Phase 73
**Requirements**: PILOT-01, PILOT-02, PILOT-03
**Success Criteria**:
1. The compiler produces repeatable candidates and retains a review list for handlers it cannot translate.
2. Both pilot operations pass request and result parity in CI and complete in Chrome through the recipe route. The signed-in pilot returns a valid second page. Use Wikipedia article sections for the public read and an existing authorized app for the signed-in pilot.
3. The legacy handler remains available as a rollback for each pilot. Fixture parity gates implementation. Live verification is deferred at the user’s direction and remains required for verified labels, broader rollout sign-off, and handler retirement.

### Phase 75: Catalog migration and P0 repairs
**Goal**: Migrate straightforward reads in reviewable batches and correct inaccurate capability claims.
**Depends on**: Phase 74 fixture parity. Browser confirmation is deferred.
**Requirements**: MIG-01, MIG-02, MIG-03
**Success Criteria**:
1. Each migrated batch passes parity, gets browser smoke evidence for its app transports, and has a working cohort rollback.
2. The P0 list identifies a tested correction or an explicit unavailable disposition for each item, including the retired Microsoft and Cloudflare reads, tenant-host mismatches, misleading successes, and unsupported app stubs.
3. An approved POST read can run under its read classification. A guarded write and an unapproved POST remain blocked under existing policy.

### Phase 76: Opt-in observation and drift recovery
**Goal**: Users can verify known reads locally and recover from approved persisted-query drift.
**Depends on**: Phase 75
**Requirements**: OBS-01, OBS-02
**Success Criteria**:
1. Observation records only permitted metadata for an opted-in, eligible origin. Revoking consent stops collection and the sensitive-origin exclusion is tested.
2. A drift fixture marks a recipe stale and permits an update only for the same approved read and request contract. The updated identifier is accepted only after verification.

### Phase 77: Account-backed reads and browser fallback
**Goal**: Provide verified paths for apps that need an authorized session or a read from the visible page.
**Depends on**: Phase 76
**Requirements**: APP-01, APP-02
**Success Criteria**:
1. The next cohorts use allowed vendor APIs or approved session-bound reads and have smoke evidence from the browser. Unsupported authentication produces an explicit outcome.
2. A browser fallback returns app data visible in the selected page. Previously invented or wrongly attributed entries have verified provenance or an unavailable status with a reason.

### Phase 78: Recurring smoke and spec checks
**Goal**: Catch vendor and catalog drift after the initial migration.
**Depends on**: Phase 77
**Requirements**: CI-01, CI-02
**Success Criteria**:
1. A scheduled Chrome run reports evidence per public operation. A rate limit or temporary network failure produces a distinct, retryable outcome.
2. CI flags an unexpected endpoint removal or parameter mismatch when a spec is available. A catalog regeneration preserves reviewed overrides for migrated operations.

### Phase 79: Handler retirement and final coverage audit
**Goal**: Retire proven legacy routes and show the evidence behind advertised coverage.
**Depends on**: Phase 78
**Requirements**: DONE-01, DONE-02
**Success Criteria**:
1. All 1,166 operations in the pinned call-making read baseline route to recipes with parity. Each retired handler has a verified replacement, and unmatched handlers have an explicit disposition.
2. The full catalog has a dated browser or observed outcome for eligible apps and an explicit reason where access or policy prevents verification. Repeated smoke runs on separate dates show which operations are stable and which need follow-up.

## Progress

| Phase | Plans implemented | Status |
|---|---:|---|
| 72. Chrome smoke and hotfix evidence | 3/3 | Complete |
| 73. Recipe runtime and typed outcomes | 3/3 | Complete |
| 74. Compiler parity and two-read pilot | 2/2 | Signed-in pilot deferred |
| 75. Catalog migration and P0 repairs | 1/1 | 1,161 read recipes across 151 cohorts, final live checks open |
| 76. Opt-in observation and drift recovery | 1/1 | Offline acceptance criteria passed |
| 77. Account-backed reads and browser fallback | 1/1 | 147 recipe-bound page actions and visible-page fallback, live checks deferred |
| 78. Recurring smoke and spec checks | 1/1 | Conformance in CI, public smoke awaiting opt-in |
| 79. Handler retirement and final coverage audit | 1/1 | 1,161 of 1,166 reads migrated, five wait for evidence that needs a signed-in account or a new route, live verification and retirement deferred |

**Coverage** 21 of 21 requirements mapped.
