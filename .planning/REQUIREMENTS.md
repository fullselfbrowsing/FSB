# Requirements for FSB Verified App APIs

**Milestone** v1.4.0

**Defined** 2026-12-10

**Core value** Reliable single-attempt execution through the existing capability surface.

## v1.4.0 requirements

### Browser verification

- [x] **SMOKE-01** A read-only smoke runner invokes the packaged extension through `invoke_capability` on a selected Chrome tab. The inventory names a low-cost read and its expected result for every app or records the policy or access constraint that prevents a run.
- [x] **SMOKE-02** Each attempt produces a dated record keyed by operation and extension build, with the route, evidence source, and outcome. Fixtures, Node vendor responses, and Chrome runs remain distinguishable. Records exclude credentials, identifiers from argument values, and response bodies.
- [x] **SMOKE-03** Reconcile hotfix items A–K with main in a separately reviewable change. The Stack Overflow answer read must enforce origin checks before any redirect request or remain unavailable. Chrome checks cover the public fixes and the signed-in shortlist, including second-page cursors, when account access is available.

### Runtime and readiness

- [x] **RUN-01** Bundled, versioned recipes are validated against a closed schema and can describe typed inputs, request bodies, response projections, GraphQL reads, and bounded pagination. Existing recipe versions and handler callers continue to work.
- [x] **RUN-02** Fetches have a timeout and an enforced response byte limit. Allowed headers support routing decisions and pagination. Host rules bind requests to an approved active-tab origin or explicitly allowed origin, and redirect destinations are checked before the next request.
- [x] **RUN-03** Callers can distinguish login required, forbidden, bad input, not found or retired, rate limiting with available retry timing, timeout, server error, size limit, and response-shape failure. Transient outcomes leave the operation eligible for a later call. A projection miss can return bounded data when the response is otherwise valid.
- [x] **RUN-04** Search and the readiness report share the same derivation of `verified`, `unverified`, and `not-invocable` from execution eligibility and current evidence. Policy blocks and guarded writes override recipe availability. Fixture parity and Node smoke alone cannot promote a read to browser-verified.

### Compiler and pilot

- [x] **PILOT-01** An offline compiler emits deterministic, schema-valid recipe candidates and reports unsupported operations for review.
- [x] **PILOT-02** CI compares request and result parity for each migration, including optional inputs and pagination where applicable. Differences require an explicit, tested contract change.
- [ ] **PILOT-03** Enable a public read and a signed-in paginated read on recipes through the normal router. Each needs passing Chrome evidence and parity, with page two proven for the paginated operation. Implementation can proceed from fixture parity. Final rollout verification and handler retirement wait for Chrome evidence.

### Migration and audit repairs

- [ ] **MIG-01** Switch the initial straightforward read cohort in batches with per-operation parity and browser smoke evidence for each app transport used. A failed batch can be rolled back by cohort.
- [ ] **MIG-02** Disposition all audit P0 findings. Fix confirmed defects and prove the changed behavior, or record the reason and mark unsupported operations unavailable. Prioritize false successes, retired endpoints, tenant origins, and mislabeled handlers.
- [x] **MIG-03** Allow POST reads only when the operation, request shape, and origin are explicitly classified and proven read-only. Guarded and destructive operations retain the existing write activation policy.

### Observation and drift

- [x] **OBS-01** Users can enable and revoke local observation for eligible app origins. The observer retains only approved non-sensitive metadata needed to compare a known read with its recipe. Sensitive origins and raw request or response values are excluded.
- [x] **OBS-02** A mismatch can flag a known recipe as stale. A reviewed persisted GraphQL read may update its non-secret identifier locally only within the same approved operation, origin, and request contract. Failed verification leaves the existing policy in force.

### Account-backed reads and browser fallback

- [ ] **APP-01** Migrate account-backed reads when the supported app API or the user's existing authorized tab session can execute them within the catalog's origin and policy rules. Record unsupported authentication as a typed result.
- [ ] **APP-02** Use approved browser reads of app data visible in the active page where direct API access is unavailable. Rebuild unsupported, incorrectly attributed catalog reads from verified sources or mark them unavailable and correct their provenance.

### Recurring validation

- [ ] **CI-01** Scheduled public smoke runs exercise the packaged browser path and record transient network failures, rate limits, and unavailable endpoints distinctly.
- [x] **CI-02** Check migrated endpoints and parameters against available vendor specs in CI. Exceptions are explicit and reviewable, and catalog regeneration preserves reviewed overrides.

### Retirement and catalog audit

- [ ] **DONE-01** All 1,166 operations in the pinned call-making read baseline route to recipes with parity evidence. Retire a handler only after its replacement has approved parity and current browser evidence.
- [ ] **DONE-02** The closing audit reports dated live or observed outcomes across the full catalog, with explicit reasons for access- or policy-blocked apps. Repeat eligible smoke runs on separate dates and report remaining gaps at the operation level.

## Deferred

- New app coverage and write activation.
- Background-tab reads, pending a separate decision about user consent and tab ownership.
- Any remote scalar update channel, pending a separate design for signing and rollback. This milestone ships recipes with the extension.

## Traceability

| Requirement | Phase | Status |
|---|---|---|
| SMOKE-01 | Phase 72 | Complete |
| SMOKE-02 | Phase 72 | Complete |
| SMOKE-03 | Phase 72 | Complete |
| RUN-01 | Phase 73 | Complete |
| RUN-02 | Phase 73 | Complete |
| RUN-03 | Phase 73 | Complete |
| RUN-04 | Phase 73 | Complete |
| PILOT-01 | Phase 74 | Complete |
| PILOT-02 | Phase 74 | Complete |
| PILOT-03 | Phase 74 | Implementation ready, live pilot deferred |
| MIG-01 | Phase 75 | Fixture parity and rollback implemented, live transport evidence deferred |
| MIG-02 | Phase 75 | Confirmed defects repaired, remaining contracts under review |
| MIG-03 | Phase 75 | Complete |
| OBS-01 | Phase 76 | Complete |
| OBS-02 | Phase 76 | Complete with synthetic recovery evidence |
| APP-01 | Phase 77 | Initial cohorts implemented, live evidence deferred |
| APP-02 | Phase 77 | Fallback and provenance repairs implemented, remaining contracts under review |
| CI-01 | Phase 78 | Workflow implemented and opt-in, live execution deferred |
| CI-02 | Phase 78 | Complete |
| DONE-01 | Phase 79 | 1,161 of 1,166 reads migrated, 1,166 required. The other five have a recorded reason |
| DONE-02 | Phase 79 | Audit implemented, live and repeated evidence deferred |

**Coverage** 21 mapped, 0 unmapped.
