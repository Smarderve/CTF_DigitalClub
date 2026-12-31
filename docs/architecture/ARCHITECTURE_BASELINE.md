# Architecture Baseline — KIUT Cyber CTF

The main technical entry point for the project. It summarises the approved architecture in one place and links to the detailed documents. Read this first; follow the links for the detail you need.

**Baseline status:** **approved.** On 2026-12-15 the project owner approved decisions **D-01 to D-15**. This baseline is the accepted blueprint. The full decision statements are in [OWNER_DECISIONS.md](../planning/OWNER_DECISIONS.md) and [DECISION_REGISTER.md](../planning/DECISION_REGISTER.md). One new decision, **D-16** (registration without a university), is open and is the only product question that still gates a feature part. The review that produced this baseline is in [ARCHITECTURE_REVIEW.md](../planning/ARCHITECTURE_REVIEW.md); the finalization report is in [DECISION_FINALIZATION_REPORT.md](../reviews/DECISION_FINALIZATION_REPORT.md).

**Labels used in this document**

| Label | Meaning |
|---|---|
| **Accepted** | Approved decision (D-01 to D-15) or Accepted ADR. Build it as written. |
| **Confirmed** | Confirmed requirement from the project brief (C-xx). |
| **Deferred** | Deliberately outside the first release. |
| **Open** | Not decided (currently only D-16). |

---

## 1. At a glance

| Layer | Choice | Status |
|---|---|---|
| Frontend | React + TypeScript single-page application | Confirmed (C-03) |
| Backend | Python + Django + Django REST Framework, modular monolith | Confirmed (C-03), ADR-001 Accepted |
| Database | PostgreSQL | Confirmed (C-03) |
| API | JSON over `/api/v1/` | Confirmed (C-15) |
| Auth | Argon2id hashing; Django server-side sessions with CSRF (D-02); MFA mandatory for every administrator | Accepted (D-02) |
| Competition features | Custom Django CTF engine, no CTFd (D-01) | Accepted (D-01) |
| Event model | Multiple events over time; one active competition at a time | Confirmed |
| Scoring | Hybrid fixed + logarithmic dynamic with frozen awards, append-only ledger, first blood (D-03) | Accepted (D-03) |
| Ranking | Points → solves → earlier time final total reached (D-04) | Accepted (D-04) |
| Hints | Free hints with configurable per-challenge access limits; no point deduction (D-06) | Accepted (D-06) |
| Registration | Reduced fields (D-05); 72-hour review window with automatic expiry (D-07) | Accepted (D-05, D-07) |
| Real-time | Authenticated SSE for notifications and live challenge activity; HTTP history/actions/recovery (D-08 updated 2026-12-31) | Accepted (D-08) |
| Live challenges | Static only for the first event; live targets deferred with isolation boundary (D-09) | Accepted (D-09) |
| Admin roles | 20 permission codes with eight role bundles; two-person approval for sensitive score adjustments (D-10) | Accepted (D-10) |
| Tickets | Revoke-first reissue; checked-in ticket correction needs Super Administrator authorization + second approver (D-11) | Accepted (D-11) |
| Attachments | Competitors only in `ACTIVE`/`FROZEN`; removed at `ARCHIVED` (D-12) | Accepted (D-12) |
| Public leaderboard | Display name + university; genuine opt-out (D-13) | Accepted (D-13) |
| Scoreboard freeze | Optional per event, default OFF; submissions continue (D-14) | Accepted (D-14) |
| Retention | Short document retention; legal review pending (D-15) | Accepted (D-15) |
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
| Background work (optional) | Notification dispatch, stale-reservation expiry job (D-07), retention deletion jobs (D-15); in-process or optional Celery — not required at first |
| Email | Verification and notification delivery; failure must not block manual admission |
| Live challenge environments | Not deployed in the first release (D-09); isolated external targets only after an approved design |

Trust boundaries: browser ↔ API (all checks repeated server-side), API ↔ database (same trust domain, transactional), API ↔ private storage (authorised streaming only), API ↔ email provider, venue scanner ↔ API (authenticated operator; the QR reference is not trusted alone). Detail: [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md), [SECURITY_BOUNDARIES.md](../security/SECURITY_BOUNDARIES.md), [INTEGRATION_ARCHITECTURE.md](INTEGRATION_ARCHITECTURE.md).

---

## 3. Frontend architecture

- **Framework:** React + TypeScript SPA. **Confirmed.**
- **Route areas:** public, competitor, guest, admin; admin routes are separate from participant routes.
- **Security rule:** the frontend is not a security boundary. Route guards, hidden buttons and cached capacity are usability; every rule is enforced by the API. **Confirmed requirement (C-04).**
- **API client:** one typed client for `/api/v1/`, shared error handling for the error envelope, `credentials: 'include'` with the session cookie and the CSRF header on unsafe methods (D-02).
- **State:** server state is fetched and cached per resource; auth/session state comes from the session endpoint; no credentials or tokens in `localStorage` (D-02).
- **Feature modules:** registration and status, challenges and submission, hints/attachments, leaderboard, ticket (own QR), account preferences (display name, public-listing opt-out), admin queues and configuration, check-in scanner.
- **Live updates:** one authenticated SSE subscription per session for notifications and live challenge activity, after-commit dispatch, reconnect with Last-Event-ID and controlled HTTP count fallback; HTTP remains for history/read/preferences.
- **Errors and empty states:** capacity full offers guest registration; `ALREADY_SOLVED`, `ALREADY_CHECKED_IN`, `EMAIL_ACCOUNT_EXISTS`, deadline and permission errors each have a defined UI path.
- **Deferred:** advanced UI polish, offline/installable app, public write-up archive (only sanitized exports may be released, D-12).

Detail: [FRONTEND_DESIGN.md](FRONTEND_DESIGN.md), [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md), [API_SPECIFICATION.md](../api/API_SPECIFICATION.md).

---

## 4. Backend architecture

**Modular monolith** (ADR-001 Accepted): one deployable Django project, ten applications, service/selector rules, one PostgreSQL database. The competition features are part of this backend; there is no external CTF engine (D-01).

| Application | Owns / responsibility |
|---|---|
| `accounts` | User identity, Argon2id passwords, account states, email verification, password reset, sessions/MFA, profile (display name, public-listing opt-out) |
| `events` | Events, competition state machine, registration and submission acceptance, deadlines, freeze configuration, lifecycle transitions |
| `universities` | University catalogue, per-event allocations (quotas), atomic slot reservation/release, counters |
| `registrations` | Event registration, review/decision, cancellation/expiry, capacity outcomes, tickets, check-in, registration documents |
| `challenges` | Categories, challenges, flags (hashed), attachments, hints, availability rules, flag matching |
| `submissions` | Submission endpoint, attempt log, rate limit, submission transaction orchestration |
| `scoring` | `Solve`, append-only `ScoreLedgerEntry`, `ScoringRule`, scoring strategies, first blood, adjustments, consistency check |
| `leaderboard` | Rebuildable projection, deterministic ranking, public standings, activity feed, result snapshots |
| `administration` | Admin composition layer: workflows over domain services, no models of its own, admin endpoints and bulk operations |
| `audit` | Append-only audit log; leaf module with no domain imports |

**Rules enforced in the design:** one business rule has one owning module; no module imports another's models, views or serializers; `administration` and the API are the only top-level callers; `audit` is a leaf; cycles are forbidden (M1–M12 in [MODULE_DEPENDENCIES.md](MODULE_DEPENDENCIES.md)).

**Dependency summary (acyclic):**

```text
administration ──▶ all domain apps
submissions    ──▶ accounts, registrations, events, challenges, scoring, leaderboard, audit
registrations  ──▶ accounts, events, universities, audit
challenges     ──▶ events, leaderboard (refresh), audit     (no scoring edge in the first release: hints are free, D-06)
leaderboard    ──▶ scoring, events, registrations, audit
scoring        ──▶ events, audit            (no challenges, no leaderboard imports)
universities   ──▶ audit
events         ──▶ audit
accounts       ──▶ audit
audit          ──▶ (none)
```

**Transactions:** the operation owns the transaction. Critical write transactions: submit flag, reserve/create registration, decide registration, expire stale reservations, check in ticket, adjust score, transition event, reissue ticket, archive event. Each is allocated in [BACKEND_DESIGN.md](BACKEND_DESIGN.md) §5 and [DATA_INTEGRITY_RULES.md](../database/DATA_INTEGRITY_RULES.md) §11.

**Projection rule (closed list in `MODULE_DEPENDENCIES.md` §2.1):** any ledger change (`submissions` for solves; the administration adjustment workflow for corrections) calls `scoring` to write the ledger and then `leaderboard.refresh_entry()` in the same transaction. `scoring` never imports `leaderboard`. The hint-cost path is designed but **not enabled** in the first release (D-06).

**Admin operations:** thin workflows in `administration` combine domain services; permission codes are checked before the workflow runs; sensitive actions require a reason and write audit in the same transaction. Model ownership stays in the domain apps.

**Optional infrastructure:** Redis and Celery are recommendations, not requirements; do not add them without a measured need ([SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md)).

Detail: [BACKEND_DESIGN.md](BACKEND_DESIGN.md), [BACKEND_ARCHITECTURE.md](BACKEND_ARCHITECTURE.md), [MODULE_DEPENDENCIES.md](MODULE_DEPENDENCIES.md), [DATA_FLOW.md](DATA_FLOW.md).

---

## 5. Database architecture

- **Engine:** PostgreSQL. **Confirmed.** Isolation: default `READ COMMITTED` with explicit row locks or conditional updates; do not rely on `SERIALIZABLE` alone.
- **Ownership:** every table has one owning application. Cross-application references are schema foreign keys, not Python imports; cross-module reads use selectors and writes use services.
- **Key constraints (DB-enforced):**
  - `solves`: unique `(challenge_id, user_id)` — one award per competitor per challenge.
  - `first_bloods`: partial unique `(challenge_id)` where `voided_at IS NULL` — one active first blood, voided history kept.
  - `tickets`: unique reference; partial unique `(event_id, registration_id)` where status in `ISSUED`, `VALID`, `CHECKED_IN`; reissue revokes old before inserting new with `replacement_of_id` (D-11).
  - `check_ins`: partial unique `(ticket_id)` where outcome = `SUCCESS`; ticket conditional update on `checked_in_at IS NULL`.
  - `university_allocations`: check `competitor_reserved <= competitor_limit` (and guest equivalent) where the limit is not null; conditional reservation update.
  - `registrations`: one registration per `(event, email)` (after `EXPIRED`/`REJECTED` reapplication rules in D-07); unique competitor registration number per `(event, university)`.
  - `hint_unlocks`: unique `(hint_id, user_id)`.
  - `score_ledger_entries`: append-only; `scoring_context` stores the frozen rule snapshot (D-03).
- **Authoritative vs derived:** the score ledger is authoritative for points; `leaderboard_entries` is a projection that can be rebuilt and is reconciled before results publication; allocation counters are maintained transactionally with the holding registrations.
- **History:** competition records and ledger/audit history are never overwritten; retention deletions follow D-15 (anonymization/deletion by category), not hard delete of the official results ledger.
- **Concurrency-critical operations:** last-seat reservation, duplicate submission, concurrent first blood, duplicate decision on one registration, expiry release, duplicate check-in, reissue — each handled by a constraint and/or a lock; see [DATABASE_ARCHITECTURE.md](../database/DATABASE_ARCHITECTURE.md) §3.7 and [DATA_INTEGRITY_RULES.md](../database/DATA_INTEGRITY_RULES.md) §11.
- **Results integrity:** consistency check (`run_consistency_check`) before publication; mismatch blocks publication or requires an audited override; results snapshotted at publication.
- **Personal data:** private storage for documents, restricted access, retention per D-15 (documents 14 days after the event unless a dispute is open).

Detail: [DATABASE_ARCHITECTURE.md](../database/DATABASE_ARCHITECTURE.md), [ENTITY_RELATIONSHIPS.md](../database/ENTITY_RELATIONSHIPS.md), [DATA_DICTIONARY.md](../database/DATA_DICTIONARY.md), [DATA_INTEGRITY_RULES.md](../database/DATA_INTEGRITY_RULES.md), [ADR-004](../decisions/ADR-004-DATABASE-DESIGN.md).

---

## 6. API architecture

- **Base path:** `/api/v1/`; admin endpoints under `/api/v1/admin/`. **Versioning:** URL path. **Confirmed (C-15).**
- **Style:** JSON resources; safe methods read, unsafe methods write; no business logic in views.
- **Authentication:** cookie-based session; every unsafe request requires the CSRF token and header (D-02). Session endpoints are final.
- **Contract:** request/response shapes, field allow-lists and required fields are in [API_SPECIFICATION.md](../api/API_SPECIFICATION.md); endpoint permissions, object rules and rate limits in [API_PERMISSIONS.md](../api/API_PERMISSIONS.md); error envelope and codes in [API_ERROR_CONVENTIONS.md](../api/API_ERROR_CONVENTIONS.md).
- **Responses:** consistent envelope; errors carry `code`, `message`, `details`; validation errors list field messages; lists are paginated.
- **Security in the API:** every endpoint declares authentication and permission code; object ownership is checked in the service; clients can never send points, totals, status transitions, roles, flags from other users, opt-out flags of other users or capacity values; extra fields are rejected.
- **Guest isolation:** guest endpoints never return challenge descriptions, hints, attachments, flags or submissions; leaderboard and solve feed payloads follow D-13 and D-14.
- **Rate limiting:** per-competitor-per-challenge and per-account limits for submission, login and registration; rate limiting is an abuse control, not the only duplicate protection (the database is).
- **Idempotency:** flag submission is naturally idempotent through unique `(challenge, user)`; admin corrections and other non-idempotent admin writes use a client reference/idempotency key; check-in is protected by conditional update.
- **Status codes:** `401` unauthenticated, `403` forbidden, `404` not found or hidden, `409` state/capacity/duplicate conflict, `400` validation, `429` rate limited.

Detail: [API_ARCHITECTURE.md](API_ARCHITECTURE.md), [API_SPECIFICATION.md](../api/API_SPECIFICATION.md), [API_PERMISSIONS.md](../api/API_PERMISSIONS.md), [API_ERROR_CONVENTIONS.md](../api/API_ERROR_CONVENTIONS.md).

---

## 7. Authentication architecture (D-02 Accepted)

- **Passwords:** Argon2id. **Confirmed (C-08).**
- **Credential mechanism:** Django server-side sessions. `HttpOnly` cookie; `Secure` in production; `SameSite=Lax` (or stricter where compatible); CSRF token on every state-changing request; session key rotation on login and on privilege change; idle and absolute expiry; invalidation on logout, password change and suspension. Prefer same-site frontend and API deployment. No session identifier or auth secret is exposed to frontend JavaScript. No JWT in the browser. Token options are not used.
- **Account states:** pending verification → active → suspended / deactivated. The account becomes `ACTIVE` on email verification, or by an audited force-activate by an administrator with `participant.manage`. Registration approval does not bypass verification.
- **Registration with existing email:** anonymous registration with an email that already belongs to an account is refused with `409 EMAIL_ACCOUNT_EXISTS`; the applicant logs in and submits from the session, where `password` is omitted.
- **Login protections:** generic error messages (no account enumeration), login throttling and backoff, secure password reset with single-use expiring tokens, verification and reset tokens stored hashed, no secrets in logs.
- **Administrators:** separate named accounts, no shared logins; **MFA mandatory for every administrator account**; admin sessions use the same session mechanism with stricter expiry settings.

Detail: [AUTHENTICATION_DESIGN.md](../security/AUTHENTICATION_DESIGN.md), [ADR-003](../decisions/ADR-003-AUTHENTICATION.md), [AUTHENTICATION.md](../modules/AUTHENTICATION.md).

---

## 8. Authorization model (D-10 Accepted)

- **Actors:** `Competitor`, `Guest` (spectator), `Administrator`; public/unauthenticated visitor. **Confirmed (C-01).** Individual competition, no teams.
- **Model:** deny-by-default permission checks at the endpoint (function-level) and in services/selectors (object-level and state guards). The backend is the only enforcement point. **Confirmed (C-04, C-12).**
- **Permission codes:** 20 admin permission codes are the enforcement unit. Full list and mapping: [USER_ROLES_AND_PERMISSIONS.md](../product/USER_ROLES_AND_PERMISSIONS.md) §5, [API_PERMISSIONS.md](../api/API_PERMISSIONS.md).
- **Role bundles (eight, accepted):** Super Administrator, Competition Manager, Registration Verifier, Registration Approver, Challenge Manager, Scoring Administrator, Venue Check-in Operator, Auditor. An administrator may hold more than one bundle. Only Super Administrators (`admin.manage`) grant or revoke roles or permissions.
- **Object and state guards:** no self-decision on one's own registration; no self-adjustment of one's own score; verification and approval are separate; second authorised approval for adjustments over 10% of the current leader's score and for any adjustment after results publication (requester cannot approve own request); `audit.read` restricted to Super Administrator and Auditor; state-specific guards (event state, challenge availability, registration state, ticket state).
- **Guest isolation:** guests receive a reduced public challenge shape and are refused submission, hint and attachment endpoints by permission classes and service guards, regardless of the frontend. **Confirmed requirement (C-12).**
- **Audit:** every privileged and fairness-critical action writes an audit entry in the same transaction.

Detail: [AUTHORIZATION_DESIGN.md](../security/AUTHORIZATION_DESIGN.md), [ACCESS_CONTROL.md](../security/ACCESS_CONTROL.md), [ADR-010](../decisions/ADR-010-ADMIN-PERMISSIONS.md), [USER_ROLES_AND_PERMISSIONS.md](../product/USER_ROLES_AND_PERMISSIONS.md).

---

## 9. Challenge delivery (D-06, D-09, D-12 Accepted)

- **Models:** static challenges (description, attachments, flag) are the only delivery model in the first release (D-09). The model keeps the delivery-type field for future live challenges; no live target is deployed or provisioned.
- **Guest view:** public list shows only the public challenge shape — name, category, difficulty, value display if allowed; no description text intended for competitors, no hints, no attachments, no flags.
- **Competitor view:** challenge detail, hints, attachments and submission only when the account is active, the registration is approved, the event accepts activity and the challenge is open.
- **Flags:** stored hashed (not plaintext), compared only server-side by `challenges.match_flag()`; never serialized; attempts store a truncated/hashed submitted value; the request accepts only the challenge id and flag.
- **Attachments:** private storage outside the web root, generated storage keys, authenticated download only for eligible competitors while the event is `ACTIVE` or `FROZEN`; on `ARCHIVED`, original attachments are removed from active storage (D-12); sanitized exports only, separately.
- **Hints:** free in the first release; no points deducted (D-06); competitors only, guests refused; `hint.manage` configures and releases hints; per-challenge access limits configurable; access authorised server-side and recorded in `hint_unlocks`. The data model keeps the future cost path but it is disabled.
- **Availability:** per-challenge publish state and open/close window, checked on read and on submission; event state checked separately.

Detail: [CHALLENGE_ACCESS_FLOW.md](../workflows/CHALLENGE_ACCESS_FLOW.md), [CHALLENGE_ENGINE.md](../modules/CHALLENGE_ENGINE.md), [ADR-008](../decisions/ADR-008-FILE-STORAGE.md), [ADR-009](../decisions/ADR-009-CHALLENGE-ISOLATION.md).

---

## 10. Submission and scoring (D-03 Accepted)

**Flag submission transaction (owner: `submissions`):**

1. Authenticate from the session; load the active account and approved competitor role for the event.
2. Verify event accepts submissions (including `FROZEN`, D-14) and server time is inside the window; verify the challenge is open.
3. Apply the rate limit; check `scoring.has_solve(user, challenge)` for a fast `ALREADY_SOLVED` response.
4. Inside one transaction: optionally `challenges.lock_for_submission(challenge_id)`; `challenges.match_flag()`; on a correct flag obtain `ChallengeScoringInfo` and call `scoring.record_valid_solve(actor, challenge_id, event_id, scoring_info, submitted_at)`; call `leaderboard.refresh_entry(user, event)`; record the attempt; commit.
5. On a unique violation, the transaction rolls back and the attempt is recorded as `DUPLICATE`; the response is `ALREADY_SOLVED`.

- **Solve ownership:** `scoring` owns `Solve`, the ledger, first blood and `ScoringRule`; `submissions` owns only the attempt log and the transaction.
- **Points:** computed on the server from the challenge scoring rule; the client never sends points or totals. Each award is an append-only `ScoreLedgerEntry` with `points_delta` and a `scoring_context` snapshot.
- **Dynamic scoring:** logarithmic decay between `initial_points` and `minimum_points`, computed from `solve_count_before` with the formula and rounding in [SCORING_AND_FIRST_BLOOD.md](../modules/SCORING_AND_FIRST_BLOOD.md) §3; awarded value frozen at solve time; later rule changes affect future solves only; retroactive revaluation only through a separate audited `RULE_REVALUATION` ledger entry.
- **Fixed scoring:** constant configured value, frozen in the ledger at solve time.
- **First blood:** claimed inside the solve transaction with a conditional insert/update backed by the partial unique index; a voided first blood is retained and a promoted solve gets a new row through an audited correction.
- **Administrative correction:** `scoring.adjust_score()` validates reason, non-zero delta, type, not-self, threshold and event state; writes a new ledger entry linked to `previous_entry`; second authorised approval required above 10% of the current leader's score or after results publication (D-10); the administration workflow refreshes the projection in the same transaction; audit entry in the same transaction.
- **Consistency check:** rebuilds totals from the ledger and compares with the projection and solve awards; runs before publication and after bulk corrections.

Detail: [SUBMISSION_AND_SCORING_FLOW.md](../workflows/SUBMISSION_AND_SCORING_FLOW.md), [SCORING_AND_FIRST_BLOOD.md](../modules/SCORING_AND_FIRST_BLOOD.md), [ADR-005](../decisions/ADR-005-SCORING-ARCHITECTURE.md), [ADR-006](../decisions/ADR-006-DYNAMIC-SCORING.md).

---

## 11. Leaderboard (D-04, D-13, D-14 Accepted)

- **Source:** built from the score ledger and solves through `scoring` selectors; never from client data. `leaderboard` reads `scoring`; it never writes scoring tables.
- **Projection:** `leaderboard_entries` stores total, solved count, `last_scoring_at` and ordering inputs; refreshed in the same transaction as any ledger change by the caller; rebuildable from the ledger.
- **Ranking (D-04):** higher total points → higher solve count → earlier time the competitor reached their final total score. Deterministic, applied identically at every rebuild and in snapshots; no other tie-break without owner approval; published before the competition.
- **Freeze (D-14):** optional per event, default OFF. When enabled during `FROZEN`: live leaderboard and live solve feed hidden from competitors and guests; administrators keep the live view; submissions and scoring continue normally; challenge metadata stays visible per normal permissions; results become visible at publication. Freeze never stops scoring or rejects valid submissions.
- **Results publication:** runs the consistency check, snapshots standings at publication and marks the event `RESULTS_PUBLISHED`; the snapshot is the official result.
- **Public display (D-13):** rank, display name (defaults to full name, changeable), university, score, solve count, first-blood indicator where relevant, solve order and relative timing. Competitors may opt out of public listing: excluded from the public leaderboard, counted in internal records, visible to authorised administrators. Public ranks are consecutive over publicly listed competitors only (no gap or placeholder reveals an opted-out competitor); internal ranks include everyone. Never expose email, password, student/registration number, documents, IP, session data, audit records or submission contents.
- **Activity feed:** subject to the same public field allow-list and the D-14 freeze; never private competitor data.

Detail: [LEADERBOARD_FLOW.md](../workflows/LEADERBOARD_FLOW.md), [LEADERBOARD.md](../modules/LEADERBOARD.md).

---

## 12. Registration and allocation (D-05, D-07 Accepted)

- **Flows:** separate competitor and guest registration with independent counters; one registration per email per event (reapplication allowed after `REJECTED`/`EXPIRED` while registration is open, subject to capacity); one competitor registration number per university per event.
- **Quotas:** KIUT 5 competitor / unlimited guest; other universities 5 competitor / 10 guest; values stored per event and configurable, never hard-coded. **Confirmed (C-05).**
- **Fields (D-05):** competitor — full name, email, password, university, student ID/registration number, consent; guest — full name, email, password, university, consent. No college/faculty, department, year of study, programme or phone by default. Identity document only when the event specifically requires it. Persons without a university: **open D-16**; do not invent a path.
- **Reservation:** atomic conditional `UPDATE ... WHERE reserved < limit` on the allocation row inside the registration transaction; check constraint backstop; no read-then-write. Reservation happens before review, so a seat cannot be oversold while applications wait.
- **Capacity exhaustion:** competitor full + guest seat available → return `409 COMPETITOR_CAPACITY_FULL` with `guest_available: true`; the applicant must make a new explicit guest request (no silent audience change); both full → `409 ALL_CAPACITY_FULL` with the university name and contact route.
- **Existing account:** anonymous request with an account email → `409 EMAIL_ACCOUNT_EXISTS` (log in, submit from session without password); a logged-in user links the registration to their account.
- **Approval:** hybrid — automatic atomic reservation, then manual review; verifier records verification separately from the approver's decision; self-decision refused; transitions only through the service in one transaction.
- **Approval effects:** status `APPROVED`, ticket `ISSUED`, notification queued after commit, audit; does not activate an unverified account. Account `ACTIVE` on email verification or audited force-activate.
- **Expiry and release (D-07):** default review window 72 hours; stale `SLOT_RESERVED`/`UNDER_REVIEW` expire automatically and release the slot. Cancellation before approval, rejection and expiry release the slot immediately; approved cancellation before the event starts releases the slot and revokes the ticket; cancellation after the event starts revokes the ticket and does not reallocate the slot. Administrator extension is explicitly authorised, reason-recorded, audited and bounded to 48 hours. Released slots are available to other eligible applicants.
- **Allocation changes:** lowering a limit below the current reserved count is refused unless forced with an audited reason; deactivating a university with reservations is refused.

Detail: [REGISTRATION_ARCHITECTURE.md](../workflows/REGISTRATION_ARCHITECTURE.md), [REGISTRATION_AND_VERIFICATION.md](../modules/REGISTRATION_AND_VERIFICATION.md), [UNIVERSITY_ALLOCATIONS.md](../modules/UNIVERSITY_ALLOCATIONS.md).

---

## 13. Tickets and check-in (D-11 Accepted)

- **States:** stored ticket lifecycle is `ISSUED`, `VALID`, `CHECKED_IN`, `REVOKED`. `INVALID` is not a stored state; it is the validation result for a reference that does not resolve or whose registration is not approved and is recorded on the check-in attempt.
- **Issue:** on registration approval in the same transaction; opaque random reference with unique constraint; one active ticket per `(event, registration)` enforced by a partial unique index.
- **Ownership:** the QR payload is returned only through the authenticated owner endpoint (`GET /me/ticket`); never enumerable; the payload is not trusted by the server.
- **Validation and check-in:** the scanner UI sends the reference to an authenticated operator endpoint (`checkin.perform`); the backend resolves the ticket, requires the registration `APPROVED` and the event in a check-in-allowed state, then performs a single conditional update on `tickets.checked_in_at IS NULL` plus a partial unique index on successful `check_ins`. A second attempt returns `ALREADY_CHECKED_IN` with the original time; every attempt is recorded; operator actor audited.
- **Revocation:** automatic on rejection/cancellation/expiry in the same transaction; manual by `ticket.manage` with mandatory reason and audit.
- **Reissue (D-11):** normal reissue only when the original ticket is not `CHECKED_IN`: validate authorisation, revoke the old ticket, insert the replacement with `replacement_of_id`, commit atomically; never reactivate an old QR token. A checked-in ticket correction requires explicit Super Administrator authorization, a mandatory reason, a second authorised administrator's approval, full audit history and preservation of the original check-in record.
- **Fallback:** printed approved-attendee list if the venue device or network fails; after any database restore, attendance is re-verified (INT-78).

Detail: [TICKETS_AND_CHECK_IN.md](../modules/TICKETS_AND_CHECK_IN.md), [TICKET_AND_CHECKIN_FLOW.md](../workflows/TICKET_AND_CHECKIN_FLOW.md), [DATA_PROTECTION.md](../security/DATA_PROTECTION.md) §7.

---

## 14. Audit, security and data protection (D-15 Accepted)

- **Audit log:** append-only; written in the same transaction for privileged and fairness-critical actions (registration decisions, overrides, ticket revoke/reissue/check-in, score adjustments, scoring rule changes, challenge/flag changes, event transitions, permission changes, document access/deletion, audit export); scrubbed of passwords, hashes, tokens, session ids, flag values and document contents; restricted by `audit.read` to Super Administrator and Auditor (D-10); no update/delete path.
- **Security architecture:** backend-enforced controls mapped across authentication, authorization, data protection, file handling, submission abuse, check-in and audit. Reference: [SECURITY_BOUNDARIES.md](../security/SECURITY_BOUNDARIES.md), [THREAT_MODEL.md](../security/THREAT_MODEL.md) (T1–T54), [SECURITY_ARCHITECTURE.md](../security/SECURITY_ARCHITECTURE.md).
- **Guests:** cannot retrieve challenge descriptions, hints, attachments, flags or use submission endpoints — enforced by the API, not only the UI. **Confirmed (C-12).**
- **Frontend security rule:** no security control relies on the frontend; route guards are UX only.
- **Data protection (D-15):** documents 14 days after the event unless a dispute is open; registration identity data event end + 1 year then anonymize where possible; submission attempts event end + 90 days; check-in records event end + 90 days; audit logs event end + 1 year minimum; truncated IP/security logs 30 days; results and score ledger retained as official records with personal identifiers anonymized when no longer needed. Access to documents restricted and audited; no document contents in logs; open disputes suspend relevant deletion; backups expire under a documented cycle and a restore re-applies outstanding deletions.
- **Privacy notice:** retention periods are published before registration opens.
- **Legal prerequisite:** Tanzanian privacy and data-protection obligations must be reviewed before collecting personal data or launching. The retention policy is **not** legally validated on its own.
- **Risks:** see [ARCHITECTURE_RISK_ASSESSMENT.md](../planning/ARCHITECTURE_RISK_ASSESSMENT.md) (AR-xx); the security test plan is in [SECURITY_TESTING.md](../security/SECURITY_TESTING.md) and [TESTING_STRATEGY.md](../development/TESTING_STRATEGY.md).

---

## 15. Important integrations

| Integration | Direction | Design | Status |
|---|---|---|---|
| Email verification / notifications | API → email provider | Verification and notification tokens; after-commit queue; resend with rate limit; manual admin force-activate fallback. Failure must not block admission. | Design ready; provider choice before registration opens |
| Private file storage | API ↔ storage | Attachments and documents via authenticated API only; no public URLs; generated keys; content-type validation; retention D-12/D-15. | Ready with conditions |
| QR scanner / browser camera | Operator browser → API | The scanner decodes the reference and calls the check-in endpoint; server validation is authoritative; manual reference entry fallback. | Ready with conditions |
| Real-time updates | API → browser | Authenticated SSE for private notifications/live activity; HTTP for history/actions/recovery; ASGI single-worker deployment and external scheduler command. | Accepted (D-08 updated) |
| Live challenge targets | API → external isolated targets | Not deployed in the first release (D-09). Future boundary: separate hosts, no shared credentials or network, validated link-out. | Deferred (D-09) |
| Backups / PITR | Operations | Encrypted backups, pre/post-event exports, restore test before the first event, restore re-verification at the desk, document backup-retention cycle. | Required before the event |
| Frontend ↔ backend contract | SPA ↔ API | Single typed contract from `docs/api/`; contract check added in the implementation phase. | Ready with conditions |

Detail: [INTEGRATION_ARCHITECTURE.md](INTEGRATION_ARCHITECTURE.md).

---

## 16. Decision status in this baseline

### Accepted decisions (D-01 to D-15, approved 2026-12-15)

- **D-01** Custom Django CTF engine in the modular monolith; no CTFd.
- **D-02** Django server-side sessions with CSRF protection; MFA mandatory for every administrator.
- **D-03** Hybrid fixed and logarithmic dynamic scoring with frozen awards; `RULE_REVALUATION` for exceptional retroactive change.
- **D-04** Ranking: total points → number of solves → earlier time the final total was reached.
- **D-05** Reduced registration fields; no college/faculty, department, year, programme or phone by default.
- **D-06** Free hints with configurable per-challenge access limits; no point deduction; guests refused.
- **D-07** 72-hour review window with automatic expiry; release rules; 48-hour audited extension.
- **D-08** Originally API polling; updated 2026-12-31 to authenticated SSE plus HTTP history/actions/recovery and ASGI deployment.
- **D-09** Static challenges only for the first event; live target isolation deferred.
- **D-10** Permission codes with eight role bundles; two-person approval for sensitive score adjustments; `audit.read` restricted.
- **D-11** Revoke-first ticket replacement; checked-in ticket correction needs Super Administrator authorization, reason, second approver and full audit.
- **D-12** Challenge attachments only for eligible competitors in `ACTIVE`/`FROZEN`; removed at `ARCHIVED`; sanitized exports only.
- **D-13** Public leaderboard: display name and university; genuine public-listing opt-out; public ranks hide opted-out competitors.
- **D-14** Optional per-event scoreboard freeze, default OFF; freeze hides live board/feed but never stops submissions or scoring.
- **D-15** Short document-retention policy with baseline periods; legal review by Tanzania obligations still required.

### Confirmed requirements (build as written)

- Three user categories; individual competition; no teams. React + TypeScript, Django + DRF, PostgreSQL; modular monolith (ADR-001 Accepted).
- Backend is the single authority for eligibility, event state, flags, scoring, permissions and tickets.
- Backend apps: `accounts`, `events`, `universities`, `registrations`, `challenges`, `submissions`, `scoring`, `leaderboard`, `administration`, `audit`.
- Quotas: KIUT 5 competitor / unlimited guest; other universities 5 competitor / 10 guest; configurable.
- Registration is event-specific; hybrid approval with atomic slot reservation before review; no oversubscription.
- Passwords are Argon2id; API under `/api/v1/`; guest isolation enforced by the backend; QR tickets single-use and backend-validated.
- Scoring is hybrid fixed + dynamic with an append-only ledger; one solve per competitor per challenge; first blood correct under concurrency.
- Event states: `DRAFT`, `SCHEDULED`, `REGISTRATION_OPEN`, `REGISTRATION_CLOSED`, `ACTIVE`, `FROZEN`, `CLOSED`, `RESULTS_PUBLISHED`, `ARCHIVED`; registration states: `DRAFT`, `SUBMITTED`, `SLOT_RESERVED`, `UNDER_REVIEW`, `APPROVED`, `REJECTED`, `CANCELLED`, `EXPIRED`; stored ticket states: `ISSUED`, `VALID`, `CHECKED_IN`, `REVOKED` (`INVALID` = validation result only).

### Open

- **D-16** Registration of a person without a university. See [DECISION_REGISTER.md](../planning/DECISION_REGISTER.md) §3. Do not invent a policy; keep the D-05 fields.

### Deferred (not in the first release)

- Live challenge infrastructure and network design (D-09).
- WebSockets (SSE is now implemented for notifications; Redis multi-worker fan-out remains deferred until needed).
- Paid or point-deducted hints (D-06; data model extensible, not enabled).
- Optional Redis and Celery; add only for a measured need.
- Hosting, deployment pipeline and production operations (a later phase; backup/restore rules must be satisfied before the event).
- Public write-up/archive except sanitized exports (D-12); teams; advanced UI polish; non-flag judging.

---

## 17. Where to go next

| To do this | Read |
|---|---|
| Understand the review and its findings | [ARCHITECTURE_REVIEW.md](../planning/ARCHITECTURE_REVIEW.md) |
| See the approved decision statements | [OWNER_DECISIONS.md](../planning/OWNER_DECISIONS.md), [DECISION_REGISTER.md](../planning/DECISION_REGISTER.md) |
| See the finalization report | [DECISION_FINALIZATION_REPORT.md](../reviews/DECISION_FINALIZATION_REPORT.md) |
| Check what remains before implementation | [IMPLEMENTATION_READINESS.md](../planning/IMPLEMENTATION_READINESS.md) |
| Assess project risks | [ARCHITECTURE_RISK_ASSESSMENT.md](../planning/ARCHITECTURE_RISK_ASSESSMENT.md) |
| Design a backend module | [BACKEND_DESIGN.md](BACKEND_DESIGN.md), [MODULE_DEPENDENCIES.md](MODULE_DEPENDENCIES.md) |
| Design frontend screens | [FRONTEND_DESIGN.md](FRONTEND_DESIGN.md) |
| Design the schema or constraints | [DATABASE_ARCHITECTURE.md](../database/DATABASE_ARCHITECTURE.md), [DATA_INTEGRITY_RULES.md](../database/DATA_INTEGRITY_RULES.md) |
| Write or consume an endpoint | [API_SPECIFICATION.md](../api/API_SPECIFICATION.md), [API_PERMISSIONS.md](../api/API_PERMISSIONS.md), [API_ERROR_CONVENTIONS.md](../api/API_ERROR_CONVENTIONS.md) |
| Implement a workflow | [registration](../workflows/REGISTRATION_ARCHITECTURE.md), [challenge access](../workflows/CHALLENGE_ACCESS_FLOW.md), [submission and scoring](../workflows/SUBMISSION_AND_SCORING_FLOW.md), [leaderboard](../workflows/LEADERBOARD_FLOW.md), [ticket and check-in](../workflows/TICKET_AND_CHECKIN_FLOW.md) |
| Understand the full document set | [docs/README.md](../README.md) |
