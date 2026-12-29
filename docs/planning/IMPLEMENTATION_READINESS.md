# Implementation Readiness Assessment — KIUT Cyber CTF

Assessment of whether the project can move from architecture planning into implementation. It is a readiness judgment, not an approval: decisions **D-01 to D-15** are accepted (2026-12-15) and no longer block work. Remaining gates are engineering prerequisites, one open decision (**D-16**) and external prerequisites such as privacy/legal review.

**Statuses used**

| Status | Meaning |
|---|---|
| `Ready` | The design is complete and consistent enough to build. |
| `Ready with conditions` | Can be built when the listed engineering or external conditions are met. |
| `Blocked` | Cannot be built correctly until a named open decision or missing item is resolved. |
| `Deferred` | Deliberately out of scope for the first release. |

**Rules:** documentation existence does not equal readiness; an open decision never counts as resolved because it has a recommendation; "Ready with conditions" conditions must be tracked as tasks.

**Related:** [ARCHITECTURE_BASELINE.md](../architecture/ARCHITECTURE_BASELINE.md) · [DECISION_REGISTER.md](DECISION_REGISTER.md) · [IMPLEMENTATION_PHASES.md](IMPLEMENTATION_PHASES.md) · [DECISION_FINALIZATION_REPORT.md](../reviews/DECISION_FINALIZATION_REPORT.md)

---

## 1. Summary

**The approved decisions give a coherent baseline and the project can start Phase 1 (project skeleton and backend baseline).** The fifteen owner decisions are accepted. What remains is: (1) engineering prerequisites that the implementation phases own (test runner, CI, import linter, contract check, PostgreSQL test setup); (2) one open product decision, **D-16** (registration without a university), which affects only the registration form/allocation path for that case; (3) external prerequisites: Tanzanian privacy/data-protection legal review before collecting personal data or launching, hosting/deployment design, email provider, operations ownership.

**Decision-finalization check of the earlier inconsistency:** earlier drafts said D-01, D-02 and D-10 blocked coding while the Phase 1 table suggested D-10 did not block backend foundation work. This is resolved: all three decisions are now **accepted**, so no owner decision blocks Phase 1. The distinction that remains is between (a) accepted decisions, (b) complete documentation, (c) engineering prerequisites that are not done yet (CI, tests, import linter, contract check), (d) external prerequisites (legal review, hosting, provider), and (e) genuinely open matters (D-16 only).

| Area | Status | Condition / remaining item |
|---|---|---|
| Product requirements | `Ready` | Requirements now reflect accepted D-01 to D-15; D-16 is open for the no-university registration case only. |
| System architecture | `Ready` | Monolith, React/Django split, polling, static-only challenges and trust boundaries are coherent. |
| Backend module design | `Ready with conditions` | Engineering: add the planned import linter in Phase 1 and follow the ownership table. |
| Database design | `Ready with conditions` | Engineering: build the schema in migrations, enforce INT-01–INT-78 and partial unique indexes, test concurrency with two connections. |
| API contract | `Ready` | Session/CSRF, reduced registration fields, D-11 reissue, D-13/D-14 leaderboard responses are documented. Engineering: contract test/fixtures shared with the frontend. |
| Authentication | `Ready with conditions` | D-02 accepted (server-side sessions + CSRF). Engineering: implement session store, throttling, admin MFA, security tests. |
| Authorization | `Ready` | 20 codes and eight role bundles (D-10) documented; engineering: seed bundles, keep sensitive codes out of bundles. |
| Security design | `Ready with conditions` | Controls are backend-enforced and mapped; engineering: security test pass, production CSP/headers configuration, dependency scanning, secret management. External: privacy/legal review (D-15 note). |
| Registration and allocation | `Ready with conditions` | D-05/D-07 accepted. Engineering: expiry job (`release_stale_reservations`), concurrency tests. Open: D-16 for the no-university path only. |
| Scoring rules | `Ready` | Fixed + logarithmic dynamic formula (D-03) with frozen awards and tests; free hints (D-06). Engineering: unit tests for formula boundaries, consistency check. |
| Leaderboard | `Ready` | D-04 ranking, D-13 opt-out, D-14 freeze documented. Engineering: rebuild + consistency test. |
| Ticketing and check-in | `Ready` | D-11 revoke-first and checked-in correction workflow documented. Engineering: tests for duplicate check-in and reissue. |
| Administrative roles | `Ready` | D-10 bundles and two-person approval documented. Engineering: seed data, approval workflow tests. |
| Frontend design | `Ready with conditions` | Route tree, API client and polling hook documented. Engineering: implement against the contract. |
| Frontend/backend integration | `Ready with conditions` | Engineering: agree the contract-test mechanism and local origin/CORS/CSRF setup. |
| Testing strategy | `Ready with conditions` | Engineering: set up test runner/CI, PostgreSQL in CI, import linter, contract check. No tests exist yet. |
| File storage and delivery | `Ready with conditions` | D-12/D-15 accepted. Engineering: implement authenticated delivery, archive job (remove originals at `ARCHIVED`), retention/deletion jobs; choose storage backend at deployment. |
| Real-time updates | `Ready` | Polling (D-08) is accepted; SSE/WebSocket infrastructure deferred. Engineering: measure polling load. |
| Live challenges | `Deferred` | Static only in the first release (D-09). Live targets need separate infrastructure, threat model and security review. |
| Deployment and operations | `Ready with conditions` / not designed | No hosting or deployment design exists yet. Must be planned before the first event; backup/restore tested; operations owners named. |
| Email and notifications | `Ready with conditions` | Engineering/external: choose provider and sender domain, configure failure handling. |
| Audit | `Ready` | Append-only, scrubbed, same-transaction rule; `audit.read` restricted to Super Administrator and Auditor (D-10). Engineering: implement audit service and tests. |
| Privacy and data protection | `Ready with conditions` | D-15 retention table documented. **External prerequisite:** Tanzanian privacy and data-protection legal review before collecting personal data or launching; privacy notice published before registration opens. |

---

## 2. Area detail

### 2.1 Product requirements — `Ready`

All requirements now state the accepted rule or refer to D-16. No requirement depends on an undecided D-01 to D-15 item.

### 2.2 System architecture — `Ready`

Custom Django engine (D-01), PostgreSQL, modular monolith, React SPA, polling (D-08), static-only challenges (D-09). Redis and Celery are not required for the first release; do not add them without a measured need.

### 2.3 Backend module design — `Ready with conditions`

**Ready:** ten applications, service/selector rules, ownership table, transaction boundaries, acyclic dependency graph, closed list of ledger-mutating callers.
**Engineering conditions:** (1) set up the import linter in Phase 1 to enforce `MODULE_DEPENDENCIES.md` §3.1; (2) honour the closed caller list; (3) keep `administration` model-free; (4) keep the hint-cost path disabled (D-06).

### 2.4 Database design — `Ready with conditions`

**Ready:** logical schema, ownership, relationships, data dictionary, integrity rules INT-01–INT-78, partial unique indexes, append-only history, consistency checks, retention/deletion design.
**Engineering conditions:** enforce constraints in migrations, not only in services; test concurrency paths with two real connections; validate indexes with a seed dataset (performance is unmeasured, AR-23); implement D-07 expiry and D-15 deletion/anonymization jobs.

### 2.5 API contract — `Ready`

**Ready:** endpoint contract under `/api/v1/`, request/response shapes, session/CSRF endpoints (D-02), error codes and envelope, pagination, permission matrix, rate limits, D-05 fields, D-11 reissue, D-13/D-14 leaderboard responses, D-08 polling-compatible responses.
**Condition:** agree the contract-test/fixture mechanism between frontend and backend before parallel development.

### 2.6 Authentication — `Ready with conditions`

**Ready:** D-02 accepted — Django server-side sessions with CSRF. Argon2id, account states, verification/recovery, session rotation, idle/absolute expiry, logout and password-change invalidation, login throttling, generic errors, admin MFA mandatory.
**Engineering conditions:** configure cookie flags and CORS for the chosen same-site deployment; implement MFA enrolment/login for every administrator; implement the AU tests.

### 2.7 Authorization — `Ready`

**Ready:** 20 permission codes, eight role bundles (D-10), deny-by-default, object-level and state guards, backend enforcement rules, guest isolation, self-decision/self-adjustment prohibitions, second approver for adjustments > 10% of the current leader's score or after publication, `audit.read` restricted to Super Administrator and Auditor, mandatory reason and audit on score adjustments, only Super Administrators grant/revoke roles.
**Engineering condition:** seed the eight bundles; do not grant `challenge.flag` automatically.

### 2.8 Security design — `Ready with conditions`

**Ready:** trust boundaries, threat register (T1–T54), authentication and authorization mechanisms, secret boundary, data protection, security test plan; every control is enforced in the backend.
**Engineering conditions:** session/CSRF controls; admin MFA; concrete CSP/headers configuration; dependency vulnerability scanning; secret management for the deployment environment; a penetration/security test pass on the built system.
**External condition:** Tanzanian privacy and data-protection legal review before collecting personal data or launching.

### 2.9 Registration and allocation — `Ready with conditions`

**Ready:** separate competitor/guest flows, configurable quotas, atomic conditional reservation, hybrid approval, D-05 reduced fields, D-07 72-hour expiry/release rules, existing-account rule, concurrency proof.
**Engineering conditions:** implement the expiry job (`release_stale_reservations`), the 48-hour audited extension, release/revoke atomicity, expiry/release tests.
**Open:** D-16 — how a person without a university registers. Do not invent a path; keep the D-05 fields until decided.

### 2.10 Scoring rules — `Ready`

- **Fixed scoring:** constant value, frozen in the ledger.
- **Dynamic scoring (D-03):** one deterministic logarithmic decay formula with `initial_points`, `minimum_points`, `decay_span`, `solve_count_before`, Decimal arithmetic and half-up rounding; frozen awards; `RULE_REVALUATION` for exceptional retroactive change; unit tests for the boundaries; consistency check before publication.
- **Hints (D-06):** free, configurable per-challenge access limits, guests refused; no ledger entry.
- **Corrections:** mandatory reason, audit, second approval for adjustments > 10% of the current leader's score and for any adjustment after publication; requester cannot approve own request.

### 2.11 Leaderboard — `Ready`

**Ready:** rebuildable projection, consistency check against the ledger, snapshot at results publication; D-04 tie-break order; D-13 public fields and public-listing opt-out with public ranks over listed competitors only; D-14 optional freeze default OFF hiding live board/feed from non-administrators while submissions and scoring continue.

### 2.12 Ticketing and check-in — `Ready`

**Ready:** issuance on approval, opaque reference, QR payload returned only to the owner, stored states `ISSUED`/`VALID`/`CHECKED_IN`/`REVOKED` (`INVALID` is a validation result only), single-use check-in, revocation on registration change, audit; D-11 revoke-first reissue with `replacement_of_id`, never reactivating an old token; checked-in ticket correction requires explicit Super Administrator authorization, mandatory reason, second authorised administrator approval, full audit history and preserved original check-in record.

### 2.13 Administrative roles — `Ready`

**Ready:** 20 permission codes, eight role bundles, grant/revoke restricted to Super Administrators, multiple bundles allowed, separation of verification and approval, no self-approval, mandatory admin MFA, sensitive permissions not granted by being an administrator.

### 2.14 Frontend design — `Ready with conditions`

**Ready:** route tree, feature folders, API client, server-state approach, error and loading states, audience-specific layouts, polling hook (D-08 defaults: competitor ~5 s, guest ~10 s, hidden tab ~30 s, backoff), opt-out preference UI.
**Engineering conditions:** implement the contract; no security rule in the frontend.

### 2.15 Frontend/backend integration — `Ready with conditions`

**Ready:** shared endpoint contract, request/response shapes, error envelope, pagination.
**Engineering condition:** agree the contract-test mechanism (for example OpenAPI schema or shared fixtures) and the local origin/CORS/CSRF setup (D-02 cookies) before parallel work.

### 2.16 Testing strategy — `Ready with conditions`

**Ready:** test levels, groups (including concurrency for slots, solves, first blood, check-in), security cases, test data rules, scoring boundary tests.
**Engineering conditions:** set up the test runner/CI, PostgreSQL in CI (SQLite cannot verify row locks, partial indexes or `SELECT FOR UPDATE` semantics), and the import linter. No tests exist yet.

### 2.17 File storage and delivery — `Ready with conditions`

**Ready:** private storage, generated keys, authenticated download, content-type validation, no public URLs, document access limited to `registration.review` and audited; D-12 removal at `ARCHIVED` and sanitized exports only; D-15 document retention (14 days after the event unless a dispute is open).
**Engineering/external conditions:** choose the storage/backup configuration at deployment; implement the archive removal job, retention/deletion jobs and audit of access/deletion; backups expire under the documented cycle and restore re-applies outstanding deletions.

### 2.18 Real-time updates — `Ready`

Polling (D-08) is accepted with the documented defaults. SSE is a later option only if measured load justifies it; WebSockets are not required. Measure polling load on a prototype and keep the hook isolated.

### 2.19 Live challenges — `Deferred`

Static challenges only for the first event (D-09). Live delivery, target lifecycle, health checks and network isolation are not designed for deployment and are explicitly deferred; any future adoption needs a separate design, threat model and security review.

### 2.20 Lab and machine-environment provisioning — not implemented

Some challenge types may eventually need real machines, containers, network targets or other
hosted environments outside the competition database. That is a planned area, not a usable one
yet. There are no implemented provisioning, isolation, state-capture, reset or verification
paths for such environments in the current codebase.

Required evidence before this is treated as usable:

- [ ] A documented path from challenge definition to a working environment.
- [ ] A documented path to restrict and isolate access to that environment.
- [ ] A documented path to reset or retire the environment between attempts and events.
- [ ] A verification step that confirms the environment is provisioned, restricted and removed
      as intended.

Status: not implemented. If this area is built, working notes belong under `docs/labs/`.

### 2.21 Deployment and operations — not designed

No hosting, deployment pipeline, domain/TLS plan, production topology or backup schedule is designed. Before the first event: choose hosting/budget, write a deployment plan, run a restore test, name operations owners, define the backup-retention cycle.

### 2.22 Email and notifications — `Ready with conditions`

Notification triggers (verification, decision, ticket, cancellation, expiry) are designed with after-commit queueing. Choose provider and sender domain; configure failure handling; keep the admin force-activate and manual desk fallback independent of email.

### 2.23 Audit — `Ready`

Append-only, scrubbed fields, `actor_id`/`actor_role` primitives, same-transaction rule, `audit.read` restricted to Super Administrator and Auditor, export audited, document access/deletion audited.

### 2.24 Privacy and data protection — `Ready with conditions`

Retention table accepted (D-15). Engineering: implement deletion/anonymization jobs, dispute handling (open dispute suspends relevant deletion), backup expiry cycle, restore re-application of deletions, privacy notice content. **External prerequisite:** Tanzanian privacy and data-protection legal review before collecting personal data or launching; this policy is not legally validated.

## 2.25 Readiness check sample items

These sample checks show the kind of operational evidence the competition should have before it
relies on a capability in a live event. They are illustrative, not an exhaustive checklist.

1. A registration path works end to end from the sign-up form to an approved seat.
2. A participant account can log in, view its own registration and receive its ticket.
3. An administrator can review, verify and decide a registration queue.
4. A participant can view an open challenge, read its description and attempt a submission.
5. A correct submission is awarded once and a duplicate is refused.
6. A scoreboard freeze can be enabled and does not stop submissions, but hides the live
   leaderboard from non-administrators.
7. A checked-in ticket cannot be reused successfully.
8. An administrator with MFA can complete a sensitive administrative action with audit.
9. An environment teardown command for hosted challenge targets can be run and verified.
10. A machine reset path for hosted challenge targets can be run and verified.

Where an item is not yet available, it is recorded as not done in the relevant section above.

---

## 3. Implementation phase readiness

Based on [IMPLEMENTATION_PHASES.md](IMPLEMENTATION_PHASES.md):

| Phase | Status | Condition |
|---|---|---|
| Phase 0 — Documentation foundation | Complete | This decision finalization. |
| Phase 1 — Project skeleton and backend baseline | `Ready with conditions` | No owner decision blocks it. Engineering setup: test runner, CI, import linter, contract check; PostgreSQL available. |
| Phase 2 — Accounts and authentication | `Ready with conditions` | D-02 accepted; engineering: session/CSRF, throttling, admin MFA, tests. |
| Phase 3 — Universities, allocations and registration | `Ready with conditions` | D-05/D-07 accepted; engineering: expiry job, extension audit, concurrency tests. D-16 affects only the no-university path. |
| Phase 4 — Competition lifecycle and configuration | `Ready` | D-14 freeze configuration; state machine and guards documented. |
| Phase 5 — Challenges, categories, hints and files | `Ready` | D-06 free hints, D-09 static only, D-12 attachment retention. |
| Phase 6 — Submissions, scoring and first blood | `Ready` | D-03 formula accepted; D-04 affects Phase 7. |
| Phase 7 — Leaderboard and live activity | `Ready` | D-04, D-08, D-13, D-14 accepted. |
| Phase 8 — Tickets and check-in | `Ready` | D-11 accepted. |
| Phase 9 — Administration, audit and announcements | `Ready` | D-10 accepted: eight role bundles, permission codes, two-person approval. |
| Phase 10 — Frontend application | `Ready with conditions` | Contract check in place; no security rule in the frontend. |
| Phase 11 — Security verification and rehearsal | `Ready with conditions` | Engineering: test pass, backup/restore test, dress rehearsal. External: legal review, hosting, operations owners. |
| Lab/machine provisioning (planned) | Not implemented | Deferred beyond the current phases. See §2.20 and `docs/labs/README.md`.

---

## 4. What must happen before implementation starts

1. **Accepted decisions:** D-01 to D-15 are accepted and recorded in [DECISION_REGISTER.md](DECISION_REGISTER.md). No owner approval is needed to start Phase 1.
2. **Engineering setup in Phase 1:** test runner, CI, PostgreSQL test setup, import linter, error envelope, typed API contract check.
3. **D-16** (registration without a university): required only before building the registration form/allocation path for that case. Keep D-05 fields until decided.
4. **Before registration opens:** privacy notice published with retention periods (D-15); email provider chosen; legal review of Tanzanian privacy/data-protection obligations completed (**external prerequisite, not done**).
5. **Before the competition:** backup/restore tested and operations owners named; admin MFA enrolled; security tests pass; dress rehearsal completed.
6. **Before launch/deployment:** hosting and deployment design; storage backend and backup-retention cycle; licence.

## 5. Readiness statement

The documentation baseline is **approved and ready to start Phase 1 engineering work**. It is **not fully implementation-ready** in the sense that the system does not exist yet: engineering prerequisites (CI, test setup, import linter, contract check) are not built, deployment/operations are not designed, the privacy/legal review is outstanding, and D-16 remains open for one registration path. Any statement that the project is "fully ready" or that implementation is complete would be false.
