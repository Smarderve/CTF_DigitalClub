# Implementation Readiness Assessment — KIUT Cyber CTF

Assessment of whether the project can move from architecture planning into implementation. This is a readiness judgment, not an approval: the owner decisions in [OWNER_DECISIONS.md](OWNER_DECISIONS.md) remain the gate for the affected areas.

**Statuses used**

| Status | Meaning |
|---|---|
| `Ready` | The design is complete and consistent enough to build without waiting for an owner decision. |
| `Ready with conditions` | Can be built if the listed developer-level conditions are met; no product decision blocks the work, or only an isolated part is blocked. |
| `Blocked` | Cannot be built correctly until a named owner decision or missing item is resolved. |
| `Deferred` | Deliberately out of scope for the first implementation cycle. |

**Rules:** documentation existence does not equal readiness; an open owner decision never counts as resolved because it has a recommendation; "Ready with conditions" conditions must be tracked as tasks.

**Related:** [ARCHITECTURE_REVIEW.md](ARCHITECTURE_REVIEW.md) · [ARCHITECTURE_BASELINE.md](../architecture/ARCHITECTURE_BASELINE.md) · [IMPLEMENTATION_PHASES.md](IMPLEMENTATION_PHASES.md) · [DECISION_REGISTER.md](DECISION_REGISTER.md)

---

## 1. Summary

The project is **conditionally ready to start Phase 1**. The documents are internally consistent and the critical workflows are validated, but several areas cannot be finished without owner answers. The first coding phase should not begin until D-01, D-02 and D-10 are confirmed; registration and event rules (D-05, D-07) can follow in time for the registration phase, and scoring/leaderboard rules (D-03, D-04, D-06, D-14) in time for the competition phase.

| Area | Status | Gate / missing item |
|---|---|---|
| Product requirements | `Ready with conditions` | Confirmed requirements are complete; open business rules (D-04 to D-07, D-13, D-14) must be resolved before the related features are built. |
| System architecture | `Ready` | Monolith, React/Django split and trust boundaries are coherent (ADR-001). |
| Backend module design | `Ready with conditions` | Cycles removed in Task 03; implementation must add the planned import linter and follow the ownership table. |
| Database design | `Ready with conditions` | Logical schema and integrity rules are complete; schema is built with the engine decision (D-01) and must implement INT-01–INT-78 and the partial unique indexes. |
| API contract | `Ready with conditions` | Endpoint contract, error envelope and permissions are complete; F-07 error code and F-11 duplicate removed; auth section depends on D-02. |
| Authentication | `Blocked` | D-02 (session cookie versus token) must be confirmed before auth code, session API and frontend auth state are built. |
| Authorization | `Ready with conditions` | Permission codes, object/state guards and deny-by-default model are complete; the role bundles and threshold (D-10) block admin UI and seed data. |
| Security design | `Ready with conditions` | Controls are backend-enforced and mapped to the threat model; session/CSRF controls depend on D-02; admin MFA and role model depend on D-10; live-challenge isolation depends on D-09. |
| Registration and allocation | `Blocked` | D-05 (fields/document) and D-07 (cancellation/expiry) must be confirmed; allocation arithmetic and concurrency design are ready. |
| Scoring rules | `Blocked` for dynamic and hints; `Ready` for fixed scoring | Fixed challenges can be built now; D-03 (dynamic formula) and D-06 (hint cost) block dynamic scoring and paid hints. |
| Leaderboard | `Blocked` for ranking/freeze/public board | D-04 (tie-break), D-14 (freeze) and D-13 (public display) must be confirmed; projection rebuild and ledger integrity are ready. |
| Ticketing and check-in | `Ready with conditions` | Issue/validate/check-in design is ready after F-08/F-09; D-11 (reissue of a checked-in ticket) blocks only the override path. |
| Administrative roles | `Blocked` | D-10 (role bundles, two-person threshold, audit readers) must be confirmed. |
| Frontend design | `Ready with conditions` | Route tree, feature modules, API client and state model are complete; auth flow depends on D-02, admin screens depend on D-10. |
| Frontend/backend integration | `Ready with conditions` | Shared API contract and error envelope are ready; agree on generated/typed fixtures and the contract test before parallel work starts. |
| Testing strategy | `Ready with conditions` | Test levels and concurrency test cases are defined; the test runner, CI and import linter are not set up yet (implementation setup task). |
| File storage and delivery | `Ready with conditions` | Private storage and signed/proxied download design are ready; retention (D-12, D-15) must be decided before archive/document deletion jobs. |
| Real-time updates | `Deferred` (transport alternatives) | Polling is the baseline (D-08 recommendation); no WebSocket/SSE infrastructure in the first cycle unless the owner chooses otherwise. |
| Live challenges | `Deferred` | D-09; static challenges are unaffected. If live challenges are required for the first event, this moves to `Blocked`. |
| Deployment and operations | `Blocked` | No hosting/deployment design exists (out of scope until an implementation phase); backup/restore plan and owner must be confirmed before the event. |
| Email and notifications | `Ready with conditions` | Notification triggers are designed; email provider choice, sender domain and failure fallback must be set before registration opens. |
| Audit | `Ready` | Append-only log, scrubbed fields, same-transaction rule and permission are coherent. |

---

## 2. Area detail

### 2.1 Product requirements — `Ready with conditions`

- **What is ready:** the vision, scope, functional and non-functional requirements, roles, lifecycle, user flows and acceptance criteria exist and are consistent.
- **Condition:** several requirements have kind `P` (proposed) or explicitly defer to an open decision. Acceptance criteria for tie-break, hint costs, cancellation/expiry, freeze and public display cannot be written as final until the owner decides.
- **How to resolve:** owner answers D-04, D-05, D-06, D-07, D-13, D-14; update `REQUIREMENTS.md` with the chosen rule and remove the open marker.

### 2.2 System architecture — `Ready`

- Monolith, trust boundaries, frontend/backend separation, optional Redis/Celery and the multi-event model are coherent.
- No blocker. Redis and Celery are not required for the first release; do not add them without a measured need.

### 2.3 Backend module design — `Ready with conditions`

- **What is ready:** the ten applications, service/selector rules, ownership table, transaction boundaries and the acyclic dependency graph are documented (cycles removed in Task 03).
- **Conditions:** (1) set up the import linter to enforce `MODULE_DEPENDENCIES.md` §3.1; (2) ensure the closed list of ledger-mutating callers is honoured; (3) keep `administration` model-free. These are setup tasks in Phase 1.
- **Dependency on D-01:** the app skeleton assumes the custom Django engine.

### 2.4 Database design — `Ready with conditions`

- **What is ready:** logical schema, ownership, relationships, data dictionary, integrity rules INT-01–INT-78, partial unique indexes, append-only history and consistency checks.
- **Conditions:** implement in PostgreSQL; enforce the constraints in migrations, not only in services; test concurrency paths with two real connections; validate indexes with a seed dataset (performance is unmeasured, AR-23).
- **Blocked parts:** dynamic scoring columns are already modelled, so no schema rewrite follows D-03; retention and deletion jobs wait for D-12/D-15. Schema creation itself waits for D-01.

### 2.5 API contract — `Ready with conditions`

- **What is ready:** endpoint-level contract under `/api/v1/`, request/response shapes, error codes and envelope, pagination, permission matrix, rate limits.
- **Conditions:** the authentication section is written for the recommended session scheme and must be adjusted if D-02 chooses tokens; the contract test/fixture generation between frontend and backend must be agreed before parallel development; F-07 (`EMAIL_ACCOUNT_EXISTS`) is included.
- **How to resolve:** confirm D-02, then freeze the auth endpoints (`/auth/login`, `/auth/logout`, `/auth/session`, password reset) in the contract.

### 2.6 Authentication — `Blocked`

- **Why blocked:** D-02 decides session cookie versus token. Login/logout endpoints, CSRF handling, session expiry/revocation, the frontend API client and the security tests differ by option.
- **What exists:** Argon2id is confirmed; account states, verification/recovery/MFA design and session controls are documented.
- **How to resolve:** owner confirms D-02 (recommendation: session cookie + CSRF). Then implement the auth layer behind the permission model; the permission checks do not change with the choice.

### 2.7 Authorization — `Ready with conditions`

- **What is ready:** 20 permission codes, deny-by-default, object-level and state guards, backend enforcement rules, guest isolation.
- **Condition:** admin role bundles, the second-approver threshold and audit readers are D-10. Endpoint guards can be written against permission codes before the bundles are confirmed, but the admin UI, role seed data and threshold tests cannot.

### 2.8 Security design — `Ready with conditions`

- **What is ready:** trust boundaries, threat register (T1–T54), authentication and authorization mechanisms, secret boundary, data protection, security test plan. Every security control is enforced in the backend.
- **Conditions:** session/CSRF controls depend on D-02; admin MFA and separation of duties depend on D-10; retention and document privacy depend on D-15 and D-05; live-challenge isolation depends on D-09.
- **Missing before production:** concrete CSP/headers configuration, dependency vulnerability scanning, secret management for the deployment environment, and a penetration/security test pass on the built system. These are implementation-phase tasks.

### 2.9 Registration and allocation — `Blocked`

- **What is ready:** separate competitor/guest flows, configurable quotas, atomic conditional reservation, hybrid approval, rejection/cancellation release, ticket creation, existing-account rule, concurrency proof.
- **Why blocked:** D-05 decides the form fields and document requirement; D-07 decides cancellation and whether stale reservations expire. Building the form or an expiry timer before those answers risks rework.
- **What can start now:** the `universities` allocation service and concurrency tests do not depend on D-05/D-07 (they use ids and integers). Only the registration forms and lifecycle jobs wait.
- **How to resolve:** owner answers D-05 and D-07; then implement the registration service, forms and expiry job (if chosen).

### 2.10 Scoring rules — mixed

- **Fixed scoring:** `Ready`. `scoring.record_valid_solve`, ledger, first blood, fixed values, append-only rule and consistency check can be built after D-01.
- **Dynamic scoring:** `Blocked` by D-03. The strategy interface and `ScoringRule` model are designed, but the formula and parameters are not confirmed and must not be published or enabled before approval.
- **Hints:** `Blocked` by D-06 only for cost hints; free hints (if chosen) can be built without a ledger path.
- **Corrections:** `Ready with conditions` — the threshold and second-approver role come from D-10.

### 2.11 Leaderboard — `Blocked` (ranking uses open rules)

- **What is ready:** rebuildable projection, consistency check against the ledger, snapshot at results publication, public/private field separation.
- **Why blocked:** D-04 fixes the deterministic tie-break; D-14 defines freeze visibility; D-13 defines public fields. Without these, ranking code and public API tests would encode assumptions.
- **What can start now:** the projection table, rebuild command, refresh service and consistency check do not depend on the tie-break and can be built and tested against a placeholder ranking function.
- **How to resolve:** owner answers D-04, D-13, D-14; then finalize ranking and public leaderboard endpoints.

### 2.12 Ticketing and check-in — `Ready with conditions`

- **What is ready:** ticket issuance on approval, opaque reference, QR payload returned only to the owner, validation states, single-use check-in, revocation on registration change, audit.
- **Conditions:** implement revoke-before-insert on reissue (F-09); store no `INVALID` ticket status (F-08); D-11 blocks only the checked-in ticket reissue override and its permission branch.
- **How to resolve:** confirm D-11 before enabling the admin reissue screen; the normal issuance/check-in path can proceed.

### 2.13 Administrative roles — `Blocked`

- **Why blocked:** D-10 decides the role bundles, the second-approver threshold and who reads audit. The admin UI, role seeds and scoring-adjustment approval flow need these answers.
- **What exists:** 20 permission codes, permission classes, object guards, admin workflows, audit requirements.
- **How to resolve:** owner confirms D-10; then seed the eight bundles (or the chosen model) and implement the admin navigation by permission.

### 2.14 Frontend design — `Ready with conditions`

- **What is ready:** route tree, feature folders, API client, server-state approach, error and loading states, audience-specific layouts.
- **Conditions:** auth state and API client interceptors depend on D-02; admin screens depend on D-10; the live-update hook uses polling until D-08 changes it.
- **No sub-blocking on D-01** for building static components, but there is nothing real to call until the backend API exists.

### 2.15 Frontend/backend integration — `Ready with conditions`

- **What is ready:** shared endpoint contract, request/response shapes, error envelope and pagination.
- **Condition:** agree the contract-test mechanism (for example OpenAPI schema or shared fixtures) and the local origin/CORS/CSRF setup (which depends on D-02 for cookies). Without it, the two sides will drift.
- **How to resolve:** add a small contract check in CI in Phase 2 once D-02 is known.

### 2.16 Testing strategy — `Ready with conditions`

- **What is ready:** test levels, groups (including concurrency for slots, solves, first blood, check-in), security cases, test data rules.
- **Conditions:** set up the test runner/CI, PostgreSQL in CI (SQLite cannot verify row locks, partial indexes or `SELECT FOR UPDATE` semantics), and the import linter. No tests exist yet; this is expected.
- **No owner decision** is needed for the strategy itself. Test cases for open behaviours (tie-break, freeze, reissue override) wait for the related decisions.

### 2.17 File storage and delivery — `Ready with conditions`

- **What is ready:** private storage, generated keys, authenticated download, content-type validation, no public URLs, document access limited to `registration.review`, audit on download.
- **Conditions:** the event's storage/backup configuration must be chosen at deployment; D-12 and D-15 decide archive and deletion timing; a public archive (D-12 C) is out of scope unless chosen.
- **How to resolve:** confirm D-12 and D-15; implement the archive/retention job afterwards.

### 2.18 Real-time updates — `Deferred` beyond polling

- Polling is the baseline for the first event. SSE/WebSocket work is deferred until D-08 or a measured load need.
- **Condition:** measure polling load on a prototype; keep the client polling hook isolated so the transport can change without touching feature components.

### 2.19 Live challenges — `Deferred`

- Static challenges are the default scope until D-09 is confirmed. Live delivery, target lifecycle, health checks and network isolation are not designed for deployment and are explicitly deferred.
- If the owner requires live challenges for the first event, this area becomes `Blocked` and needs an infrastructure design and a new phase before the event.

### 2.20 Deployment and operations — `Blocked`

- **Why blocked:** no hosting, deployment pipeline, domain/TLS plan, production topology or backup schedule is designed (Task 03 scope excludes it). The architecture is deployment-agnostic (single Django process, PostgreSQL, private storage).
- **What is missing:** owner/organizer decisions on hosting and budget; a deployment phase in [IMPLEMENTATION_PHASES.md](IMPLEMENTATION_PHASES.md); a tested restore and a named operations owner (see owner operational confirmations).
- **How to resolve:** plan deployment before the first live event; run a restore test and a dress rehearsal on the event network.

### 2.21 Email and notifications — `Ready with conditions`

- **What is ready:** notification triggers (verification, decision, ticket, cancellation), after-commit queueing rule.
- **Conditions:** choose provider and sender domain; configure failure handling; keep the admin force-activate and manual desk fallback independent of email delivery. No owner decision needed beyond provider/budget.

### 2.22 Audit — `Ready`

- Append-only, scrubbed fields, `audit_id`/`actor_id` primitives, same-transaction rule, `audit.read` restricted and export audited. No blocker; who holds `audit.read` comes from D-10.

---

## 3. Implementation phase readiness

Based on [IMPLEMENTATION_PHASES.md](IMPLEMENTATION_PHASES.md):

| Phase | Status | Gate |
|---|---|---|
| Phase 0 — Repository and tooling setup | `Ready with conditions` | D-01 (engine); tooling choices (linter, CI, test runner) are developer-level. |
| Phase 1 — Core backend: accounts, events, audit, auth skeleton | `Blocked` | D-01 and D-02. Events and audit can start once D-01 is confirmed; auth waits for D-02. |
| Phase 2 — Universities, registrations, tickets | `Blocked` | D-05, D-07; universities service can start earlier; D-11 blocks only reissue override. |
| Phase 3 — Challenges, submissions, scoring (fixed) | `Ready with conditions` after D-01 | D-03 for dynamic, D-06 for hint cost; guest isolation and concurrency tests required. |
| Phase 4 — Leaderboard, admin operations | `Blocked` | D-04, D-10, D-13, D-14. |
| Phase 5 — Frontend implementation | `Blocked` in the auth/admin parts, otherwise `Ready with conditions` | D-02, D-10; contract check in place. |
| Phase 6 — Hardening, deployment and dress rehearsal | `Blocked` | Deployment design, backup/restore test, load test, D-08 measurement, security test pass. |

---

## 4. What must happen before implementation starts

1. Owner confirms **D-01** (engine), **D-02** (authentication), **D-10** (admin roles). These block coding from starting.
2. Owner confirms or updates the ADR statuses in the decision register; the baseline moves from "recommended" to "approved" for those items.
3. The Task 03 consistency fixes are in the documentation (done; see [ARCHITECTURE_REVIEW.md](ARCHITECTURE_REVIEW.md)).
4. Phase 0 setup adds the test runner, CI, import linter and contract check as planned implementation controls.
5. Before the registration phase opens: **D-05**, **D-07** confirmed.
6. Before the competition: **D-03**, **D-04**, **D-06**, **D-13**, **D-14**, **D-15** confirmed; backup/restore tested; operational owners named.

## 5. Readiness statement

The documentation is **ready for formal review and for starting Phase 0/1 only after the three critical decisions are confirmed**. It is **not yet ready for implementation as a whole**: authentication, registration forms and rules, dynamic scoring, ranking rules and administrative roles are blocked by owner decisions, and deployment/operations are outside the current planning scope. Any statement that the project is "fully ready" would be false until the list in §4 is satisfied.
