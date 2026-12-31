# KIUT Cyber CTF — Documentation

This folder holds the project documentation. It is the shared source of truth for developers and coding agents. Read the documents here before you write code.

**Repository:** https://github.com/Smarderve/CTF_DigitalClub · **Root entry point:** [../README.md](../README.md) · **Agent rules:** [../AGENTS.md](../AGENTS.md)

The project is at the documentation and foundation stage. Nothing described here is implemented yet.

---

## How to read this documentation

There are three kinds of statements in these documents, and they are always labelled:

| Label | Meaning |
|---|---|
| **Accepted / Requirement** | Approved by the project owner (D-01 to D-15 or a confirmed requirement). Build it as written. |
| **Technical proposal** | A developer-level implementation proposal that does not need owner approval. Adopt it unless the owner objects. |
| **Open decision** | Not decided. Tracked as `D-xx` in the [decision register](planning/DECISION_REGISTER.md). Do not assume an answer. Currently only **D-16** (registration without a university). |

When in doubt, the decision register wins. On 2026-12-15 the project owner approved **D-01 to D-15**; they are `ACCEPTED`. The record is in [OWNER_DECISIONS.md](planning/OWNER_DECISIONS.md) and the finalization report is in [reviews/DECISION_FINALIZATION_REPORT.md](reviews/DECISION_FINALIZATION_REPORT.md).

## Suggested reading order

1. [Product overview](product/PRODUCT_OVERVIEW.md) — what the platform is.
2. [Requirements](product/REQUIREMENTS.md) — the functional and non-functional requirements.
3. [User roles and permissions](product/USER_ROLES_AND_PERMISSIONS.md) — who may do what.
4. [User flows](product/USER_FLOWS.md) — how people move through the product.
5. [Competition lifecycle](product/COMPETITION_LIFECYCLE.md) — states and transitions.
6. [System architecture](architecture/SYSTEM_ARCHITECTURE.md) — components and trust boundaries.
7. [Architecture baseline](architecture/ARCHITECTURE_BASELINE.md) — the main technical entry point: the approved architecture, accepted decisions and deferred items.
8. [Owner decisions](planning/OWNER_DECISIONS.md) — the accepted decisions D-01 to D-15 and the one open question D-16.
9. Then the module documents for the area you will work on.

## Document map

### Product

| Document | Purpose |
|---|---|
| [PRODUCT_OVERVIEW.md](product/PRODUCT_OVERVIEW.md) | Vision, problem, audience, scope, non-goals |
| [REQUIREMENTS.md](product/REQUIREMENTS.md) | Numbered functional and non-functional requirements, acceptance criteria |
| [USER_ROLES_AND_PERMISSIONS.md](product/USER_ROLES_AND_PERMISSIONS.md) | The permission matrix for competitors, guests and administrators |
| [USER_FLOWS.md](product/USER_FLOWS.md) | Registration, approval, solve, check-in and admin workflows with diagrams |
| [COMPETITION_LIFECYCLE.md](product/COMPETITION_LIFECYCLE.md) | Competition states, transitions, guards and deadline enforcement |

### Architecture

| Document | Purpose |
|---|---|
| [ARCHITECTURE_BASELINE.md](architecture/ARCHITECTURE_BASELINE.md) | Main technical entry point: accepted decisions, confirmed requirements and deferred items |
| [SYSTEM_ARCHITECTURE.md](architecture/SYSTEM_ARCHITECTURE.md) | Components, data flow, trust boundaries, optional infrastructure |
| [FRONTEND_ARCHITECTURE.md](architecture/FRONTEND_ARCHITECTURE.md) | React application structure, routing, state, API client, UI states |
| [BACKEND_ARCHITECTURE.md](architecture/BACKEND_ARCHITECTURE.md) | Django applications, layering, service boundaries, transactions |
| [API_ARCHITECTURE.md](architecture/API_ARCHITECTURE.md) | Versioned API areas, resources, authorisation and validation per area |
| [DATABASE_DESIGN.md](architecture/DATABASE_DESIGN.md) | Conceptual entities, relationships, constraints, derived vs historical data |

### Modules

| Document | Purpose |
|---|---|
| [AUTHENTICATION.md](modules/AUTHENTICATION.md) | Accounts, login, sessions, recovery, MFA, account lifecycle |
| [REGISTRATION_AND_VERIFICATION.md](modules/REGISTRATION_AND_VERIFICATION.md) | Event registration, verification, approval and rejection |
| [UNIVERSITY_ALLOCATIONS.md](modules/UNIVERSITY_ALLOCATIONS.md) | Quotas, slot reservation, concurrency safety |
| [CHALLENGE_ENGINE.md](modules/CHALLENGE_ENGINE.md) | Categories, challenges, attachments, hints, flags, static vs live delivery |
| [SUBMISSION_AND_FLAG_VALIDATION.md](modules/SUBMISSION_AND_FLAG_VALIDATION.md) | Submission pipeline, validation, attempts, rate limits |
| [SCORING_AND_FIRST_BLOOD.md](modules/SCORING_AND_FIRST_BLOOD.md) | Fixed and dynamic scoring, ledger, corrections, first blood |
| [LEADERBOARD.md](modules/LEADERBOARD.md) | Ranking, tie-breaking, live updates, final results |
| [TICKETS_AND_CHECK_IN.md](modules/TICKETS_AND_CHECK_IN.md) | QR tickets, validation states, single-use check-in |
| [ADMINISTRATION.md](modules/ADMINISTRATION.md) | Admin modules, workflows, role separation, audit |
| [SEEDED_CHALLENGES.md](modules/SEEDED_CHALLENGES.md) | Built-in static challenge seed, solutions and verification steps |

### Security

| Document | Purpose |
|---|---|
| [SECURITY_ARCHITECTURE.md](security/SECURITY_ARCHITECTURE.md) | Security principles, controls, and where each control lives |
| [THREAT_MODEL.md](security/THREAT_MODEL.md) | Assets, actors, threats, mitigations |
| [ACCESS_CONTROL.md](security/ACCESS_CONTROL.md) | Authorisation model, object-level and function-level checks |
| [DATA_PROTECTION.md](security/DATA_PROTECTION.md) | Personal data, uploaded documents, retention, backups |
| [SECURITY_TESTING.md](security/SECURITY_TESTING.md) | Security test plan and required cases |

### Development

| Document | Purpose |
|---|---|
| [DEVELOPMENT_STANDARDS.md](development/DEVELOPMENT_STANDARDS.md) | Code quality rules and conventions |
| [TESTING_STRATEGY.md](development/TESTING_STRATEGY.md) | Test levels, required coverage, how to test concurrency |
| [GIT_WORKFLOW.md](development/GIT_WORKFLOW.md) | Branching, commit rules, forbidden operations |
| [PROJECT_STRUCTURE.md](development/PROJECT_STRUCTURE.md) | The planned repository layout (target, not current) |

### Planning

| Document | Purpose |
|---|---|
| [ROADMAP.md](planning/ROADMAP.md) | Milestones and outcomes |
| [IMPLEMENTATION_PHASES.md](planning/IMPLEMENTATION_PHASES.md) | Ordered phases with entry and exit criteria |
| [DECISION_REGISTER.md](planning/DECISION_REGISTER.md) | Every confirmed requirement, accepted decision (D-01 to D-15) and open decision (D-16) |
| [KNOWN_RISKS.md](planning/KNOWN_RISKS.md) | Risks, impact, mitigation, owner |
| [ARCHITECTURE_REVIEW.md](planning/ARCHITECTURE_REVIEW.md) | Task 03 critical review: findings, fixes, workflow validation |
| [OWNER_DECISIONS.md](planning/OWNER_DECISIONS.md) | Accepted decision record D-01 to D-15 and the open matter D-16 |
| [IMPLEMENTATION_READINESS.md](planning/IMPLEMENTATION_READINESS.md) | Readiness status per area and phase, with remaining engineering/external prerequisites |
| [ARCHITECTURE_RISK_ASSESSMENT.md](planning/ARCHITECTURE_RISK_ASSESSMENT.md) | Architecture risk register `AR-xx` with mitigations and owner gates |

### References

| Document | Purpose |
|---|---|
| [TECHNICAL_REFERENCES.md](references/TECHNICAL_REFERENCES.md) | Official sources used to support the documentation |

### Architecture blueprint (Task 02)

Detailed design documents produced after the foundation set. Read them with the `architecture/`, `modules/` and `security/` documents above.

| Document | Purpose |
|---|---|
| [architecture/SYSTEM_ARCHITECTURE.md](architecture/SYSTEM_ARCHITECTURE.md) | Components, trust boundaries, optional infrastructure (foundation; updated index) |
| [architecture/BACKEND_DESIGN.md](architecture/BACKEND_DESIGN.md) | Per-application design: models, services, business rules, tests |
| [architecture/FRONTEND_DESIGN.md](architecture/FRONTEND_DESIGN.md) | Route tree, folder structure, API client, state, feature modules |
| [architecture/MODULE_DEPENDENCIES.md](architecture/MODULE_DEPENDENCIES.md) | Dependency graph, allowed and forbidden imports, cross-module patterns |
| [architecture/DATA_FLOW.md](architecture/DATA_FLOW.md) | Resource classification and data flows per operation |
| [architecture/INTEGRATION_ARCHITECTURE.md](architecture/INTEGRATION_ARCHITECTURE.md) | External and internal integration points, failure matrix |
| [database/DATABASE_ARCHITECTURE.md](database/DATABASE_ARCHITECTURE.md) | Logical schema design, ownership, concurrency, derived vs authoritative |
| [database/ENTITY_RELATIONSHIPS.md](database/ENTITY_RELATIONSHIPS.md) | ER diagrams and cardinality rules |
| [database/DATA_DICTIONARY.md](database/DATA_DICTIONARY.md) | Field-level definitions, sensitivity and editability |
| [database/DATA_INTEGRITY_RULES.md](database/DATA_INTEGRITY_RULES.md) | Constraint, transaction and reconciliation rules (`INT-xx`) |
| [api/API_SPECIFICATION.md](api/API_SPECIFICATION.md) | Endpoint-level API contract with request/response shapes |
| [api/API_PERMISSIONS.md](api/API_PERMISSIONS.md) | Endpoint permission matrix, object rules, rate limits |
| [api/API_ERROR_CONVENTIONS.md](api/API_ERROR_CONVENTIONS.md) | Error envelope, status codes, code catalogue, idempotency |
| [security/AUTHENTICATION_DESIGN.md](security/AUTHENTICATION_DESIGN.md) | Login, sessions, CSRF, MFA, recovery, revocation mechanics |
| [security/AUTHORIZATION_DESIGN.md](security/AUTHORIZATION_DESIGN.md) | Actor model, permission classes, object/state guards, admin model |
| [security/SECURITY_BOUNDARIES.md](security/SECURITY_BOUNDARIES.md) | Trust boundaries B1–B11 and the secret data boundary |
| [security/THREAT_MODEL.md](security/THREAT_MODEL.md) | Structured threat register with risk ratings and required tests |
| [workflows/REGISTRATION_ARCHITECTURE.md](workflows/REGISTRATION_ARCHITECTURE.md) | Registration, reservation, concurrency, review and edge cases |
| [workflows/CHALLENGE_ACCESS_FLOW.md](workflows/CHALLENGE_ACCESS_FLOW.md) | Challenge access decision, attachments, hints, live targets |
| [workflows/SUBMISSION_AND_SCORING_FLOW.md](workflows/SUBMISSION_AND_SCORING_FLOW.md) | Flag submission, transaction integrity, first blood, corrections |
| [workflows/LEADERBOARD_FLOW.md](workflows/LEADERBOARD_FLOW.md) | Projection updates, ranking, freeze, publication |
| [workflows/TICKET_AND_CHECKIN_FLOW.md](workflows/TICKET_AND_CHECKIN_FLOW.md) | Ticket issuance, QR boundary, validation, duplicate prevention |

### Architecture review and finalization (Task 03)

| Document | Purpose |
|---|---|
| [architecture/ARCHITECTURE_BASELINE.md](architecture/ARCHITECTURE_BASELINE.md) | Concise technical baseline and main entry point; links to all detail |
| [planning/ARCHITECTURE_REVIEW.md](planning/ARCHITECTURE_REVIEW.md) | Findings F-01 to F-13, consistency cleanup, workflow validation |
| [planning/OWNER_DECISIONS.md](planning/OWNER_DECISIONS.md) | Owner questions grouped as architecture, competition rules, security/privacy, operations, future |
| [planning/IMPLEMENTATION_READINESS.md](planning/IMPLEMENTATION_READINESS.md) | Readiness by area and phase, with blocking decisions |
| [planning/ARCHITECTURE_RISK_ASSESSMENT.md](planning/ARCHITECTURE_RISK_ASSESSMENT.md) | Risks AR-01 to AR-30, priority and residual risks |

### Architecture decision records

Statuses: `Accepted`, `Proposed`, `Rejected`, `Superseded`. All ADRs below are `Accepted` following the owner's approval of D-01 to D-15 on 2026-12-15.

| ADR | Title | Status |
|---|---|---|
| [ADR-001](decisions/ADR-001-BACKEND-ARCHITECTURE.md) | Backend architecture: modular monolith | Accepted |
| [ADR-002](decisions/ADR-002-CTF-ENGINE.md) | CTF engine: custom Django vs CTFd | Accepted (D-01) |
| [ADR-003](decisions/ADR-003-AUTHENTICATION.md) | Authentication method | Accepted (D-02) |
| [ADR-004](decisions/ADR-004-DATABASE-DESIGN.md) | Database design strategy | Accepted (D-04, D-05, D-07, D-10, D-12, D-13, D-15) |
| [ADR-005](decisions/ADR-005-SCORING-ARCHITECTURE.md) | Scoring architecture | Accepted (D-03, D-06) |
| [ADR-006](decisions/ADR-006-DYNAMIC-SCORING.md) | Dynamic scoring formula | Accepted (D-03) |
| [ADR-007](decisions/ADR-007-REALTIME-UPDATES.md) | Real-time update strategy | Accepted (D-08) |
| [ADR-008](decisions/ADR-008-FILE-STORAGE.md) | File storage and secure delivery | Accepted (D-05, D-12, D-15) |
| [ADR-009](decisions/ADR-009-CHALLENGE-ISOLATION.md) | Challenge isolation integration | Accepted (D-09) |
| [ADR-010](decisions/ADR-010-ADMIN-PERMISSIONS.md) | Administrative permission model | Accepted (D-10) |

## Maintenance rules

- Keep one fact in one document. Link instead of copying.
- If you change a rule, change it everywhere. Use the search terms listed in the [consistency checklist](README.md#consistency-checklist).
- Update the [decision register](planning/DECISION_REGISTER.md) when a decision is made or opened.
- Record technical decisions and changes to them as ADRs in [docs/decisions/](decisions/). Change an ADR status to `Accepted` only with the owner's confirmation, and record the decision ID in the ADR and the decision register.
- Do not describe planned behaviour as implemented behaviour.

## Consistency checklist

Before you finish a documentation change, verify these terms agree across all files:

| Topic | Canonical value |
|---|---|
| User categories | `Competitor`, `Guest` (spectator), `Administrator` |
| Competition format | Individual. No teams. |
| Competitor quota | 5 per university, configurable |
| Guest quota | KIUT unlimited, other universities 10, configurable |
| API base | `/api/v1/` |
| Backend applications | `accounts`, `events`, `universities`, `registrations`, `challenges`, `submissions`, `scoring`, `leaderboard`, `administration`, `audit` |
| Password hashing | Argon2id |
| Authentication scheme | Django server-side sessions with CSRF protection; MFA mandatory for every administrator (D-02) |
| Scoring | Hybrid fixed + logarithmic dynamic with frozen awards (D-03); formula in ADR-006 / SCORING_AND_FIRST_BLOOD §3 |
| Tie-break | Total points → number of solves → earlier time final total was reached (D-04) |
| Registration fields | Competitor: full name, email, password, university, student ID/registration number, consent; Guest: full name, email, password, university, consent; no college/faculty, department, year, programme or phone by default (D-05); document only if the event requires it |
| Hints | Free; configurable per-challenge access limits; guests refused; no point deduction (D-06) |
| Registration expiry | 72-hour review window, automatic expiry, release rules, 48-hour audited extension (D-07) |
| Real-time transport | Authenticated SSE per session for private notifications/live challenge activity, with HTTP history/read actions/recovery and controlled fallback; leaderboard pages retain documented HTTP polling (D-08 updated 2026-12-31) |
| Live challenges | Static challenges only in the first release; live targets deferred (D-09) |
| Admin roles | 20 permission codes; eight role bundles; only Super Administrators grant/revoke roles; `audit.read` for Super Administrator and Auditor only; second approval above 10% of the current leader's score or after publication (D-10) |
| Ticket reissue | Revoke-first; `replacement_of_id`; checked-in ticket correction needs Super Administrator authorization, reason, second approver, full audit (D-11) |
| Attachment retention | Competitors only in `ACTIVE`/`FROZEN`; removed at `ARCHIVED`; sanitized exports only (D-12) |
| Public leaderboard | Display name + university; genuine public-listing opt-out; public ranks over listed competitors only (D-13) |
| Scoreboard freeze | Optional per event, default OFF; hides live board/feed from competitors and guests; submissions and scoring continue (D-14) |
| Retention | Documents 14 days after event unless dispute open; registration identity data event + 1 year; attempts and check-in records event + 90 days; audit event + 1 year minimum; truncated IP logs 30 days; results/ledger retained, identifiers anonymized (D-15) |
| Competition states | `DRAFT`, `SCHEDULED`, `REGISTRATION_OPEN`, `REGISTRATION_CLOSED`, `ACTIVE`, `FROZEN`, `CLOSED`, `RESULTS_PUBLISHED`, `ARCHIVED` |
| Registration states | `DRAFT`, `SUBMITTED`, `SLOT_RESERVED`, `UNDER_REVIEW`, `APPROVED`, `REJECTED`, `CANCELLED`, `EXPIRED` |
| Ticket states | Stored lifecycle: `ISSUED`, `VALID`, `CHECKED_IN`, `REVOKED`. `INVALID` is only a validation result, never a stored ticket status. |
| Solve ownership | `Solve` belongs to `scoring`; `submissions` calls `scoring.record_valid_solve()`, then `leaderboard.refresh_entry()` in the same transaction |
| Scoring dependency rule | `scoring` imports neither `challenges` nor `leaderboard`; it receives a `ChallengeScoringInfo` value object. `audit` imports no domain app. |
| Account activation | On email verification, or audited admin force-activate (`participant.manage`); approval does not bypass verification |
| Existing account on registration | Anonymous `POST /registrations` with an account email returns `409 EMAIL_ACCOUNT_EXISTS`; log in and submit from the session |
| Authorization model | Permission grants (`administrator_permissions`) with role bundles; roles are presets, not the check |
| Decision records | Every proposed/approved technical decision has an ADR in `docs/decisions/`; open decisions are `D-xx` in the register |
