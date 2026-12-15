# Architecture Baseline — KIUT Cyber CTF

The main technical entry point for the project. It summarises the recommended architecture in one place and links to the detailed documents. Read this first; follow the links for the detail you need.

**Baseline status:** **not fully approved.** This is the reviewed baseline from Task 03: confirmed requirements, the recommended technical design awaiting owner approval, and deferred items are labelled throughout. Implementation must not treat a recommended item as approved. The owner decisions that change this baseline are in [docs/planning/OWNER_DECISIONS.md](../planning/OWNER_DECISIONS.md); the review that produced it is in [docs/planning/ARCHITECTURE_REVIEW.md](../planning/ARCHITECTURE_REVIEW.md).

**Labels used in this document**

| Label | Meaning |
|---|---|
| **Confirmed** | Confirmed requirement or an Accepted ADR. Build it as written. |
| **Recommended — pending approval** | A technical recommendation from Task 02/03. Not approved until the owner records the linked decision. |
| **Deferred** | Deliberately outside the first implementation cycle or awaiting a later phase. |

---

## 1. At a glance

| Layer | Choice | Status |
|---|---|---|
| Frontend | React + TypeScript single-page application (separate build, same product) | Confirmed (C-03) |
| Backend | Python + Django + Django REST Framework, modular monolith | Confirmed (C-03), ADR-001 Accepted |
| Database | PostgreSQL | Confirmed (C-03) |
| API | JSON over `/api/v1/` | Confirmed (C-15) |
| Auth | Argon2id password hashing; session-cookie mechanism recommended | Hashing confirmed (C-08); mechanism pending D-02 |
| Competition features | Custom Django engine (not CTFd) | Recommended — pending D-01 |
| Event model | Multiple events over time; one active competition at a time | Confirmed |
| Scoring | Hybrid fixed + dynamic challenges, append-only ledger, first blood | Confirmed model; dynamic formula pending D-03 |
| Real-time | Polling first; SSE/WebSocket only if justified | Recommended — pending D-08 |
| Live challenges | Boundary documented; deployment deferred | Pending D-09 |
| Hosting / deployment | Not designed in this phase | Deferred |

---

## 2. Product architecture

The platform is an independent web application for running a university cyber CTF: competitor and guest registration with university quotas, manual approval, challenge delivery, flag submission, scoring, a live leaderboard, QR tickets with venue check-in, and administration with audit.

| Component | Responsibility |
|---|---|
| React SPA | Public pages (leaderboard, public challenge list), competitor workspace, guest view, check-in scanner UI, admin console |
| Django REST API | The only authority for identity, eligibility, event state, challenge access, flags, scoring, tickets and permissions |
| PostgreSQL | System of record for every entity, constraint and transaction boundary |
| Private file storage | Challenge attachments and identity documents; served only through authenticated API endpoints |
| Background work (optional) | Notification dispatch, stale-reservation expiry, deletion jobs; in-process or optional Celery — not required at first (recommended) |
| Email | Verification and notification delivery; failure must not block manual admission |
| Live challenge environments | Isolated external targets; not part of the main application network (D-09; deferred deployment) |

Trust boundaries: browser ↔ API (all checks repeated server-side), API ↔ database (same trust domain, transactional), API ↔ private storage (authorised streaming only), API ↔ email provider, API ↔ live targets (isolated, boundary only), venue scanner ↔ API (authenticated operator; the QR reference is not trusted alone). Detail: [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md), [SECURITY_BOUNDARIES.md](../security/SECURITY_BOUNDARIES.md), [INTEGRATION_ARCHITECTURE.md](INTEGRATION_ARCHITECTURE.md).

---

## 3. Frontend architecture

- **Framework:** React + TypeScript SPA. **Confirmed.**
- **Route areas:** public, competitor, guest, admin; admin routes are separate from participant routes.
- **Security rule:** the frontend is not a security boundary. Route guards, hidden buttons and cached capacity are usability; every rule is enforced by the API. **Confirmed requirement (C-04).**
- **API client:** one typed client for `/api/v1/`, shared error handling for the error envelope, credentials per D-02, CSRF header for unsafe methods if session cookies are chosen.
- **State:** server state is fetched and cached per resource; auth/session state comes from the session endpoint; no credentials or tokens in `localStorage` under the recommended cookie design.
- **Feature modules:** registration and status, challenges and submission, hints/attachments, leaderboard, ticket (own QR), admin queues and configuration, check-in scanner.
- **Live updates:** polling with backoff; the transport is isolated behind a hook so SSE can replace it later (D-08).
- **Errors and empty states:** capacity full offers guest registration; `ALREADY_SOLVED`, `ALREADY_CHECKED_IN`, `EMAIL_ACCOUNT_EXISTS`, deadline and permission errors each have a defined UI path.
- **Deferred:** advanced UI polish, offline/installable app, public write-up archive.

Detail: [FRONTEND_DESIGN.md](FRONTEND_DESIGN.md), [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md), [API_SPECIFICATION.md](../api/API_SPECIFICATION.md).

---

## 4. Backend architecture

**Modular monolith** (ADR-001 Accepted): one deployable Django project, ten applications, service/selector rules, one PostgreSQL database.

| Application | Owns / responsibility |
|---|---|
| `accounts` | User identity, Argon2id passwords, account states, email verification, password reset, sessions/MFA, profile |
| `events` | Events, competition state machine, registration and submission acceptance, deadlines, lifecycle transitions |
| `universities` | University catalogue, per-event allocations (quotas), atomic slot reservation/release, counters |
| `registrations` | Event registration, review/decision, capacity outcomes, tickets, check-in, registration documents |
| `challenges` | Categories, challenges, flags (hashed), attachments, hints, availability rules, flag matching |
| `submissions` | Submission endpoint, attempt log, rate limit, submission transaction orchestration |
| `scoring` | `Solve`, append-only `ScoreLedgerEntry`, `ScoringRule`, scoring strategies, first blood, adjustments, consistency check |
| `leaderboard` | Rebuildable projection, ranking, public standings, activity feed, result snapshots |
| `administration` | Admin composition layer: workflows over domain services, no models of its own, admin endpoints and bulk operations |
| `audit` | Append-only audit log; leaf module with no domain imports |

**Rules enforced in the design:** one business rule has one owning module; no module imports another's models, views or serializers; `administration` and the API are the only top-level callers; `audit` is a leaf; cycles are forbidden (M1–M12 in [MODULE_DEPENDENCIES.md](MODULE_DEPENDENCIES.md)).

**Dependency summary (acyclic):**

```text
administration ──▶ all domain apps
submissions    ──▶ accounts, registrations, events, challenges, scoring, leaderboard, audit
registrations  ──▶ accounts, events, universities, audit
challenges     ──▶ events, scoring (hint cost only), leaderboard (refresh), audit
leaderboard    ──▶ scoring, events, registrations, audit
scoring        ──▶ events, audit            (no challenges, no leaderboard imports)
universities   ──▶ audit
events         ──▶ audit
accounts       ──▶ audit
audit          ──▶ (none)
```

**Transactions:** the operation owns the transaction. Critical write transactions: submit flag, reserve/create registration, decide registration, check in ticket, adjust score, transition event, reissue ticket. Each is allocated in [BACKEND_DESIGN.md](BACKEND_DESIGN.md) §5 and [DATA_INTEGRITY_RULES.md](../database/DATA_INTEGRITY_RULES.md) §11.

**Projection rule:** any ledger change (`submissions` for solves, the administration adjustment workflow for corrections, `challenges` for an approved hint cost) calls `scoring` to write the ledger and then `leaderboard.refresh_entry()` in the same transaction. `scoring` never imports `leaderboard`.

**Admin operations:** thin workflows in `administration` combine domain services; admin permissions are checked before the workflow runs; sensitive actions require a reason and write audit in the same transaction. Model ownership stays in the domain apps.

**Optional infrastructure:** Redis and Celery are recommendations, not requirements; do not add them without a measured need (ADR-007/ADR-008; [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md)).

Detail: [BACKEND_DESIGN.md](BACKEND_DESIGN.md), [BACKEND_ARCHITECTURE.md](BACKEND_ARCHITECTURE.md), [MODULE_DEPENDENCIES.md](MODULE_DEPENDENCIES.md), [DATA_FLOW.md](DATA_FLOW.md).

---

## 5. Database architecture

- **Engine:** PostgreSQL. **Confirmed.** Isolation: default `READ COMMITTED` with explicit row locks or conditional updates; do not rely on `SERIALIZABLE` alone.
- **Ownership:** every table has one owning application. Cross-application references are schema foreign keys, not Python imports; cross-module reads use selectors and writes use services.
- **Key constraints (DB-enforced):**
  - `solves`: unique `(challenge_id, user_id)` — one award per competitor per challenge.
  - `first_bloods`: partial unique `(challenge_id)` where `voided_at IS NULL` — one active first blood, voided history kept.
  - `tickets`: unique reference; partial unique `(event_id, registration_id)` where status in `ISSUED`, `VALID`, `CHECKED_IN`; reissue revokes old before inserting new.
  - `check_ins`: partial unique `(ticket_id)` where outcome = `SUCCESS`; ticket conditional update on `checked_in_at IS NULL`.
  - `university_allocations`: check `competitor_reserved <= competitor_limit` (and guest equivalent) where the limit is not null; conditional reservation update.
  - `registrations`: one registration per `(event, email)`; unique competitor registration number per `(event, university)`.
  - `hint_unlocks`: unique `(hint_id, user_id)`.
- **Authoritative vs derived:** the score ledger is authoritative for points; `leaderboard_entries` is a projection that can be rebuilt and is reconciled before results publication; allocation counters are maintained transactionally with the holding registrations.
- **History:** `solves`, `score_ledger_entries`, `first_bloods`, `submissions`, `registrations`, `check_ins`, `audit_logs` and result snapshots are never hard-deleted; no update/delete path for ledger and audit.
- **Concurrency-critical operations:** last-seat reservation, duplicate submission, concurrent first blood, duplicate decision on one registration, duplicate check-in, reissue — each handled by a constraint and/or a lock; see [DATABASE_ARCHITECTURE.md](../database/DATABASE_ARCHITECTURE.md) §3.7 and [DATA_INTEGRITY_RULES.md](../database/DATA_INTEGRITY_RULES.md) §11.
- **Results integrity:** consistency check (`run_consistency_check`) before publication; mismatch blocks publication or requires an audited override; results snapshotted at publication.
- **Personal data:** private storage for documents, restricted access, retention pending D-15.

Detail: [DATABASE_ARCHITECTURE.md](../database/DATABASE_ARCHITECTURE.md), [ENTITY_RELATIONSHIPS.md](../database/ENTITY_RELATIONSHIPS.md), [DATA_DICTIONARY.md](../database/DATA_DICTIONARY.md), [DATA_INTEGRITY_RULES.md](../database/DATA_INTEGRITY_RULES.md), [ADR-004](../decisions/ADR-004-DATABASE-DESIGN.md).

---

## 6. API architecture

- **Base path:** `/api/v1/`; admin endpoints under `/api/v1/admin/`. **Versioning:** URL path. **Confirmed (C-15).**
- **Style:** JSON resources; safe methods read, unsafe methods write; no business logic in views.
- **Contract:** request/response shapes, field allow-lists and required fields are in [API_SPECIFICATION.md](../api/API_SPECIFICATION.md); endpoint permissions, object rules and rate limits in [API_PERMISSIONS.md](../api/API_PERMISSIONS.md); error envelope and codes in [API_ERROR_CONVENTIONS.md](../api/API_ERROR_CONVENTIONS.md).
- **Responses:** consistent envelope; errors carry `code`, `message`, `details`; validation errors list field messages; lists are paginated.
- **Security in the API:** every endpoint declares authentication and permission; object ownership is checked in the service; clients can never send points, totals, status transitions, roles, flags from other users or capacity values; extra fields are rejected.
- **Rate limiting:** per-competitor-per-challenge and per-account limits for submission, login and registration; rate limiting is an abuse control, not the only duplicate protection (the database is).
- **Idempotency:** flag submission is naturally idempotent through unique `(challenge, user)`; admin corrections and other non-idempotent admin writes use a client reference/idempotency key; check-in is protected by conditional update.
- **Status codes:** `401` unauthenticated, `403` forbidden, `404` not found or hidden, `409` state/capacity/duplicate conflict, `400` validation, `429` rate limited.
- **Frontend/backend parallel work:** the contract is complete enough for stubs; the auth endpoints are final only after D-02.

Detail: [API_ARCHITECTURE.md](API_ARCHITECTURE.md), [API_SPECIFICATION.md](../api/API_SPECIFICATION.md), [API_PERMISSIONS.md](../api/API_PERMISSIONS.md), [API_ERROR_CONVENTIONS.md](../api/API_ERROR_CONVENTIONS.md).

---

## 7. Authentication architecture

- **Passwords:** Argon2id. **Confirmed (C-08).**
- **Credential mechanism:** **recommended — pending D-02**: server-side session cookie (`HttpOnly`, `Secure`, `SameSite=Lax`) with CSRF token for unsafe requests, session rotation on login/privilege change, idle and absolute expiry, invalidation on logout and password change, server-side revocation on suspension. Token alternative documented in ADR-003.
- **Account states:** pending verification → active → suspended / deactivated (as described in [AUTHENTICATION.md](../modules/AUTHENTICATION.md) and [AUTHENTICATION_DESIGN.md](../security/AUTHENTICATION_DESIGN.md)). The account becomes `ACTIVE` on email verification, or by an audited force-activate by an administrator with `participant.manage`. Registration approval does not bypass verification.
- **Registration with existing email:** anonymous registration with an email that already belongs to an account is refused with `409 EMAIL_ACCOUNT_EXISTS`; the applicant logs in and submits from the session, where `password` is omitted.
- **Login protections:** generic error messages (no account enumeration), rate limiting and backoff, secure password reset with single-use expiring tokens, verification and reset tokens stored hashed, no secrets in logs.
- **Administrators:** separate named accounts, no shared logins; MFA recommended (mandatory for Super administrator and Scoring administrator if D-10 is approved). Admin sessions use the same mechanism with stricter cookie/expiry settings.

Detail: [AUTHENTICATION_DESIGN.md](../security/AUTHENTICATION_DESIGN.md), [ADR-003](../decisions/ADR-003-AUTHENTICATION.md), [AUTHENTICATION.md](../modules/AUTHENTICATION.md).

---

## 8. Authorization model

- **Actors:** `Competitor`, `Guest` (spectator), `Administrator`; public/unauthenticated visitor. **Confirmed (C-01).** Individual competition, no teams.
- **Model:** deny-by-default permission checks at the endpoint (function-level) and in services/selectors (object-level and state guards). The backend is the only enforcement point. **Confirmed (C-04, C-12).**
- **Permission codes:** 20 admin permission codes covering events, universities, registration review/decide, challenges, hints, submissions view, scoring view/adjust, leaderboard, tickets, participants, audit read/export, admin management (full list in [README.md](../README.md) / [API_PERMISSIONS.md](../api/API_PERMISSIONS.md)).
- **Role bundles:** **recommended — pending D-10**: eight named bundles over the permission codes — Super administrator, Competition manager, Registration verifier, Registration approver, Challenge manager, Scoring administrator, Venue check-in operator, Auditor. Users may hold more than one.
- **Object and state guards:** no self-decision on one's own registration; no self-adjustment of one's own score; second approver above a configured threshold (value pending D-10); state-specific guards (event state, challenge availability, registration state, ticket state); audit reader can read/export but not mutate competition data.
- **Guest isolation:** guests receive a reduced public challenge shape and are refused submission, hint and attachment endpoints by permission classes and service guards, regardless of the frontend. **Confirmed requirement (C-12).**
- **Audit:** every privileged and fairness-critical action writes an audit entry in the same transaction.

Detail: [AUTHORIZATION_DESIGN.md](../security/AUTHORIZATION_DESIGN.md), [ACCESS_CONTROL.md](../security/ACCESS_CONTROL.md), [ADR-010](../decisions/ADR-010-ADMIN-PERMISSIONS.md), [USER_ROLES_AND_PERMISSIONS.md](../product/USER_ROLES_AND_PERMISSIONS.md).

---

## 9. Challenge delivery

- **Models:** static challenges (description, attachments, flag) and live challenges (connection details / link-out to an isolated target). **Confirmed (C-13);** live deployment is deferred (D-09).
- **Guest view:** public list shows only the public challenge shape — name, category, value display if allowed, no description text intended for competitors, no hints, no attachments, no flags, no live connection details.
- **Competitor view:** challenge detail, hints, attachments and submission only when the account is active, the registration is approved, the event accepts activity and the challenge is open.
- **Flags:** stored hashed (not plaintext), compared only server-side by `challenges.match_flag()`; never serialized; attempts store a truncated/hashed submitted value; the request accepts only the challenge id and flag.
- **Attachments:** private storage outside the web root, generated storage keys, authenticated download with permission and event/challenge state checks; browser content-type handling safe; retention under D-12.
- **Hints:** unlock through the challenge service; whether a cost applies is pending D-06; if cost is approved, unlocking writes a `HINT` ledger entry and refreshes the leaderboard projection in the same transaction.
- **Availability:** per-challenge publish state and open/close window, checked on read and on submission; event state checked separately.

Detail: [CHALLENGE_ACCESS_FLOW.md](../workflows/CHALLENGE_ACCESS_FLOW.md), [CHALLENGE_ENGINE.md](../modules/CHALLENGE_ENGINE.md), [ADR-008](../decisions/ADR-008-FILE-STORAGE.md), [ADR-009](../decisions/ADR-009-CHALLENGE-ISOLATION.md).

---

## 10. Submission and scoring

**Flag submission transaction (owner: `submissions`):**

1. Authenticate from the session; load the active account and approved competitor role for the event.
2. Verify event accepts submissions and server time is inside the window; verify the challenge is open.
3. Apply the rate limit; check `scoring.has_solve(user, challenge)` for a fast `ALREADY_SOLVED` response.
4. Inside one transaction: optionally `challenges.lock_for_submission(challenge_id)`; `challenges.match_flag()`; on a correct flag obtain `ChallengeScoringInfo` and call `scoring.record_valid_solve(actor, challenge_id, event_id, scoring_info, submitted_at)`; call `leaderboard.refresh_entry(user, event)`; record the attempt; commit.
5. On a unique violation, the transaction rolls back and the attempt is recorded as `DUPLICATE`; the response is `ALREADY_SOLVED`.

- **Solve ownership:** `scoring` owns `Solve`, the ledger, first blood and `ScoringRule`; `submissions` owns only the attempt log and the transaction. **Confirmed architecture rule.**
- **Points:** computed on the server from the challenge scoring rule; the client never sends points or totals. Each award is an append-only `ScoreLedgerEntry` with `points_delta` and a `scoring_context` snapshot.
- **First blood:** claimed inside the solve transaction with a conditional insert/update backed by the partial unique index; a voided first blood is retained and a promoted solve gets a new row through an audited correction.
- **Dynamic scoring:** **recommended — pending D-03** (ADR-006): CTFd-style logarithmic decay with value frozen at solve time; the strategy interface is pure (`calculate(config, solve_count_before)`); display values can change during the event, awarded values never do; retroactive revaluation is a separate audited ledger operation, not the default.
- **Fixed scoring:** works with no open decision (all strategies `fixed`).
- **Administrative correction:** `scoring.adjust_score()` validates reason, non-zero delta, type, not-self, threshold and event state; writes a new ledger entry linked to `previous_entry`; the administration workflow then refreshes the projection in the same transaction; audit entry in the same transaction.
- **Consistency check:** rebuilds totals from the ledger and compares with the projection and solve awards; runs on demand, before publication and after bulk corrections.

Detail: [SUBMISSION_AND_SCORING_FLOW.md](../workflows/SUBMISSION_AND_SCORING_FLOW.md), [SCORING_AND_FIRST_BLOOD.md](../modules/SCORING_AND_FIRST_BLOOD.md), [ADR-005](../decisions/ADR-005-SCORING-ARCHITECTURE.md), [ADR-006](../decisions/ADR-006-DYNAMIC-SCORING.md).

---

## 11. Leaderboard

- **Source:** built from the score ledger and solves through `scoring` selectors; never from client data. `leaderboard` reads `scoring`; it never writes scoring tables. **Confirmed.**
- **Projection:** `leaderboard_entries` stores total, solved count, last scoring time and ordering inputs; refreshed in the same transaction as any ledger change by the caller; rebuildable from the ledger.
- **Ranking:** deterministic on stored inputs. **Tie-break is pending D-04**; recommendation: total points → solved count → earlier time of reaching the final score. Not hard-coded until approved.
- **Freeze:** optional per event; **pending D-14**. If enabled, during `FROZEN` the public board is hidden from non-administrators while administrators see the live board; default recommended: not used.
- **Results publication:** runs the consistency check, snapshots standings at publication and marks the event `RESULTS_PUBLISHED`; the snapshot is the official result.
- **Public display:** **pending D-13**; recommendation: display name (opt-out allowed) + university, no email/student number/documents; grades and timestamps as configured.
- **Activity feed:** public only fields suitable per D-13; never private competitor data.

Detail: [LEADERBOARD_FLOW.md](../workflows/LEADERBOARD_FLOW.md), [LEADERBOARD.md](../modules/LEADERBOARD.md).

---

## 12. Registration and allocation

- **Flows:** separate competitor and guest registration with independent counters; one registration per email per event; one competitor number per university per event. **Confirmed.**
- **Quotas:** KIUT 5 competitor / unlimited guest; other universities 5 competitor / 10 guest; values stored per event and configurable, never hard-coded. **Confirmed (C-05).**
- **Reservation:** atomic conditional `UPDATE ... WHERE reserved < limit` on the allocation row inside the registration transaction; check constraint backstop; no read-then-write. Reservation happens before review, so a seat cannot be oversold while applications wait. **Confirmed (C-06, C-07).**
- **Capacity exhaustion:** competitor full + guest seat available → return `409 COMPETITOR_CAPACITY_FULL` with `guest_available: true`; the applicant must make a new explicit guest request (no silent audience change); both full → `409 ALL_CAPACITY_FULL` with the university name and contact route. **Confirmed.**
- **Existing account:** anonymous request with an account email → `409 EMAIL_ACCOUNT_EXISTS` (log in, submit from session without password); a logged-in user links the registration to their account. (Review fix F-07.)
- **Approval:** hybrid — automatic atomic reservation, then manual review; verifier records verification separately from the approver's decision; self-decision refused; `REG-xx` transitions only through the service in one transaction. **Confirmed (C-06).**
- **Approval effects:** status `APPROVED`, ticket `ISSUED`, notification queued after commit, audit; **does not activate an unverified account**. Account `ACTIVE` on email verification or audited force-activate (review fix F-06).
- **Rejection/cancellation/expiry:** release the slot and revoke any active ticket in the same transaction; rejection reason shown to the applicant. **Expiry and cancellation policy pending D-07** (recommendation: 72-hour review window).
- **Fields and verification:** **pending D-05** (recommendation: minimal required list + document only if the event requires it).
- **Allocation changes:** lowering a limit below the current reserved count is refused unless forced with an audited reason; deactivating a university with reservations is refused.

Detail: [REGISTRATION_ARCHITECTURE.md](../workflows/REGISTRATION_ARCHITECTURE.md), [REGISTRATION_AND_VERIFICATION.md](../modules/REGISTRATION_AND_VERIFICATION.md), [UNIVERSITY_ALLOCATIONS.md](../modules/UNIVERSITY_ALLOCATIONS.md).

---

## 13. Tickets and check-in

- **States:** stored ticket lifecycle is `ISSUED`, `VALID`, `CHECKED_IN`, `REVOKED`. `INVALID` is **not** a stored state; it is the validation result for a reference that does not resolve or whose registration is not approved and is recorded on the check-in attempt. (Review fix F-08; canonical five value names remain for documentation consistency.)
- **Issue:** on registration approval in the same transaction; opaque random reference with unique constraint; one active ticket per `(event, registration)` enforced by a partial unique index.
- **Ownership:** the QR payload is returned only through the authenticated owner endpoint (`GET /me/ticket`); never enumerable; the payload is not trusted by the server.
- **Validation and check-in:** the scanner UI sends the reference to an authenticated operator endpoint (`check-in` permission); the backend resolves the ticket, requires the registration `APPROVED` and the event in a check-in-allowed state, then performs a single conditional update on `tickets.checked_in_at IS NULL` plus a partial unique index on successful `check_ins`. A second attempt returns `ALREADY_CHECKED_IN` with the original time; every attempt is recorded; operator actor audited.
- **Revocation:** automatic on rejection/cancellation/expiry in the same transaction; manual by `ticket.manage` with mandatory reason and audit.
- **Reissue:** **pending D-11** on checked-in tickets; recommended: revoke old ticket first, then insert the new row with `replacement_of_id`, same transaction; a checked-in ticket requires an explicit audited override.
- **Fallback:** printed approved-attendee list if the venue device or network fails; after any database restore, attendance is re-verified (INT-78).

Detail: [TICKETS_AND_CHECK_IN.md](../modules/TICKETS_AND_CHECK_IN.md), [TICKET_AND_CHECKIN_FLOW.md](../workflows/TICKET_AND_CHECKIN_FLOW.md), [DATA_PROTECTION.md](../security/DATA_PROTECTION.md) §7.

---

## 14. Audit and security

- **Audit log:** append-only; written in the same transaction for privileged and fairness-critical actions (registrations decisions, overrides, ticket revoke/reissue/check-in, score adjustments, scoring rule changes, challenge/flag changes, event transitions, permission changes, audit export); scrubbed of passwords, hashes, tokens, session ids, flag values and document contents; restricted by `audit.read`; no update/delete path. **Confirmed design.**
- **Security architecture:** backend-enforced controls mapped across authentication, authorization, data protection, file handling, submission abuse, check-in and audit. Reference: [SECURITY_BOUNDARIES.md](../security/SECURITY_BOUNDARIES.md), [THREAT_MODEL.md](../security/THREAT_MODEL.md) (T1–T54), [SECURITY_ARCHITECTURE.md](../security/SECURITY_ARCHITECTURE.md).
- **Guests:** cannot retrieve challenge descriptions, hints, attachments, flags or use submission endpoints — enforced by the API, not only the UI. **Confirmed (C-12).**
- **Frontend security rule:** no security control relies on the frontend; route guards are UX only.
- **Data protection:** identity documents in private storage, access audited, minimal fields, deletion after the review window; retention periods **pending D-15**; public display **pending D-13**; backup/restore and restore re-verification are required operational controls.
- **Risks:** see [ARCHITECTURE_RISK_ASSESSMENT.md](../planning/ARCHITECTURE_RISK_ASSESSMENT.md) (AR-xx); the security test plan is in [SECURITY_TESTING.md](../security/SECURITY_TESTING.md) and [TESTING_STRATEGY.md](../development/TESTING_STRATEGY.md).

---

## 15. Important integrations

| Integration | Direction | Design | Status |
|---|---|---|---|
| Email verification / notifications | API → email provider | Verification and notification tokens; after-commit queue; resend with rate limit; manual admin force-activate fallback. Failure must not block admission. | Design ready; provider choice before registration opens (recommended) |
| Private file storage | API ↔ storage | Attachments and documents via authenticated API only; no public URLs; generated keys; content-type validation; retention D-12/D-15. | Ready with conditions |
| QR scanner / browser camera | Operator browser → API | The scanner decodes the reference and calls the check-in endpoint; server validation is authoritative; manual reference entry fallback. | Ready with conditions (D-11 for reissue override) |
| Real-time updates | API → browser | Polling first; SSE only if measured need; WebSocket not justified. | Recommended — pending D-08 |
| Live challenge targets | API → external isolated targets | Link-out / validated connection details only; no shared credentials or network with the main app; no deployment design yet. | Pending D-09; deferred |
| Backups / PITR | Operations | Encrypted backups, pre/post-event exports, restore test before the first event, restore re-verification at the desk. | Required before the event |
| Frontend ↔ backend contract | SPA ↔ API | Single typed contract from `docs/api/`; contract check added in Phase 2. | Ready with conditions |

Detail: [INTEGRATION_ARCHITECTURE.md](INTEGRATION_ARCHITECTURE.md).

---

## 16. Decision status in this baseline

### Confirmed (build as written)

- Three user categories; individual competition; no teams. React + TypeScript, Django + DRF, PostgreSQL; modular monolith (ADR-001 Accepted).
- Backend is the single authority for eligibility, event state, flags, scoring, permissions and tickets.
- Backend apps: `accounts`, `events`, `universities`, `registrations`, `challenges`, `submissions`, `scoring`, `leaderboard`, `administration`, `audit`.
- Quotas: KIUT 5 competitor / unlimited guest; other universities 5 competitor / 10 guest; configurable.
- Registration is event-specific; hybrid approval with atomic slot reservation before review; no oversubscription.
- Passwords are Argon2id; API under `/api/v1/`; guest isolation enforced by the backend; QR tickets single-use and backend-validated.
- Scoring is hybrid fixed + dynamic with an append-only ledger; one solve per competitor per challenge; first blood correct under concurrency.
- Event states: `DRAFT`, `SCHEDULED`, `REGISTRATION_OPEN`, `REGISTRATION_CLOSED`, `ACTIVE`, `FROZEN`, `CLOSED`, `RESULTS_PUBLISHED`, `ARCHIVED`; registration states: `DRAFT`, `SUBMITTED`, `SLOT_RESERVED`, `UNDER_REVIEW`, `APPROVED`, `REJECTED`, `CANCELLED`, `EXPIRED`; stored ticket states: `ISSUED`, `VALID`, `CHECKED_IN`, `REVOKED` (`INVALID` = validation result only).

### Recommended — awaiting owner approval

| Decision | Recommended option | Blocks |
|---|---|---|
| D-01 CTF engine | Custom Django applications in this repository | Backend skeleton |
| D-02 Authentication | Session cookie + CSRF | Auth implementation |
| D-03 Dynamic scoring | Logarithmic decay, value frozen at solve time | Dynamic challenges |
| D-04 Tie-break | Points → solves → earliest time final score reached | Live ranking |
| D-05 Registration fields | Minimal list; document only if required | Registration forms |
| D-06 Hints | Free hints (cost modelled only if owner chooses) | Hint UI/ledger path |
| D-07 Cancellation/expiry | Release on cancellation; 72-hour review window | Registration lifecycle jobs |
| D-08 Real-time transport | Polling first | Too much if non-polling is chosen |
| D-09 Live challenges | Static first event; isolated network for later | Live challenge scope |
| D-10 Admin roles | Permission codes + eight role bundles; two-person threshold | Admin UI |
| D-11 Ticket reissue | Revoke + reissue; checked-in ticket only by audited override | Reissue override |
| D-12 Attachment retention | Remove when event is archived | Archive job |
| D-13 Public display | Display name + university; opt-out allowed | Public leaderboard fields |
| D-14 Scoreboard freeze | Optional, default off | Freeze UI / visibility |
| D-15 Retention periods | Proposed periods in DATA_PROTECTION §6 | Deletion jobs / privacy notice |

Full question, options, advantages, disadvantages and consequences for each: [OWNER_DECISIONS.md](../planning/OWNER_DECISIONS.md).

### Deferred

- Live challenge infrastructure and network design (D-09).
- Non-polling real-time transports (D-08 alternatives).
- Optional Redis and Celery; add only for a measured need.
- Hosting, deployment pipeline and production operations (a later phase; backup/restore rules must be satisfied before the event).
- Public write-up/archive, teams, advanced UI polish and non-flag judging (outside the current requirements).

---

## 17. Where to go next

| To do this | Read |
|---|---|
| Understand the review and its findings | [ARCHITECTURE_REVIEW.md](../planning/ARCHITECTURE_REVIEW.md) |
| Get owner decisions answered | [OWNER_DECISIONS.md](../planning/OWNER_DECISIONS.md), [DECISION_REGISTER.md](../planning/DECISION_REGISTER.md) |
| Check whether an area is ready to build | [IMPLEMENTATION_READINESS.md](../planning/IMPLEMENTATION_READINESS.md) |
| Assess project risks | [ARCHITECTURE_RISK_ASSESSMENT.md](../planning/ARCHITECTURE_RISK_ASSESSMENT.md) |
| Design a backend module | [BACKEND_DESIGN.md](BACKEND_DESIGN.md), [MODULE_DEPENDENCIES.md](MODULE_DEPENDENCIES.md) |
| Design frontend screens | [FRONTEND_DESIGN.md](FRONTEND_DESIGN.md) |
| Design the schema or constraints | [DATABASE_ARCHITECTURE.md](../database/DATABASE_ARCHITECTURE.md), [DATA_INTEGRITY_RULES.md](../database/DATA_INTEGRITY_RULES.md) |
| Write or consume an endpoint | [API_SPECIFICATION.md](../api/API_SPECIFICATION.md), [API_PERMISSIONS.md](../api/API_PERMISSIONS.md), [API_ERROR_CONVENTIONS.md](../api/API_ERROR_CONVENTIONS.md) |
| Implement a workflow | [registration](../workflows/REGISTRATION_ARCHITECTURE.md), [challenge access](../workflows/CHALLENGE_ACCESS_FLOW.md), [submission and scoring](../workflows/SUBMISSION_AND_SCORING_FLOW.md), [leaderboard](../workflows/LEADERBOARD_FLOW.md), [ticket and check-in](../workflows/TICKET_AND_CHECKIN_FLOW.md) |
| Understand the full document set | [docs/README.md](../README.md) |

**Approval reminder:** this baseline becomes the approved blueprint only when the project owner confirms the pending decisions in [OWNER_DECISIONS.md](../planning/OWNER_DECISIONS.md) and the statuses in [DECISION_REGISTER.md](../planning/DECISION_REGISTER.md) are updated.
