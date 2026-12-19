# Architecture Review — KIUT Cyber CTF

Critical review of the Task 01 and Task 02 documentation, performed in Task 03. The review checks the design against the product requirements and against how the system must behave on competition day. It is a documentation review: no code exists and nothing was executed against a running system.

**Status:** review complete. The findings below were fixed in the documentation or recorded as owner decisions; the project owner approved all fifteen decisions **D-01 to D-15** on 2026-12-15 and they are recorded as `ACCEPTED` in [DECISION_REGISTER.md](DECISION_REGISTER.md). See the finalization addendum in §6 and [DECISION_FINALIZATION_REPORT.md](../reviews/DECISION_FINALIZATION_REPORT.md).

**Related:** [ARCHITECTURE_BASELINE.md](../architecture/ARCHITECTURE_BASELINE.md) · [ARCHITECTURE_RISK_ASSESSMENT.md](ARCHITECTURE_RISK_ASSESSMENT.md) · [IMPLEMENTATION_READINESS.md](IMPLEMENTATION_READINESS.md) · [DECISION_REGISTER.md](DECISION_REGISTER.md)

---

## 1. Overall verdict

The architecture is **sound and practical**. React with TypeScript and a Django REST Framework modular monolith on PostgreSQL is the right shape for a club-run, event-based CTF with a small team and a hard competition deadline. The backend-as-source-of-truth rule is stated consistently, the ten applications match the problem domains, the concurrency model for slots, solves, first blood and check-in is correct on the important paths, and the API contract is detailed enough for frontend and backend work to proceed in parallel.

It was **not ready to approve as written**. The review found three dependency cycles that would have been baked into the code, one security-relevant ambiguity between registration approval and account activation, one account-handling flaw in anonymous registration, and several database/consistency errors. All of those are now fixed in the documents. The remaining items were owner decisions; all were approved on 2026-12-15.

| Area | Verdict | Notes |
|---|---|---|
| A. System architecture | Strong | Monolith justified; no unnecessary technology; multi-event supported |
| B. Backend architecture | Strong after fixes | Three cycles removed; ownership boundaries now acyclic and explicit |
| C. Frontend architecture | Good | Clear separation; no security rule depends on the frontend |
| D. Database architecture | Good after fixes | Concurrency model correct; duplicate state and reissue ordering fixed |
| E. API architecture | Good | Contract usable independently; duplicate endpoint row removed |
| F. Security architecture | Good | Controls are backend-enforced; auth (D-02) and admin model (D-10) are accepted |

**Findings:** 13 recorded (3 High, 5 Medium, 5 Low). Every High finding is resolved in the documentation; none required new technology.

---

## 2. Strengths

1. **The backend is the single authority.** Event state, eligibility, flag validation, points, first blood, ticket validity and permissions are all enforced server-side. The frontend design explicitly treats route guards and hidden buttons as usability, not security.
2. **The invariants have database backstops.** Unique `(challenge_id, user_id)` on solves, a partial unique index on active first bloods, a partial unique index on active tickets, a partial unique index on successful check-ins, and conditional updates for slot reservation and check-in. The design does not rely on application checks alone.
3. **Capacity reservation is designed for real concurrency.** The conditional `UPDATE ... WHERE reserved < limit` under PostgreSQL `READ COMMITTED`, with a check constraint backstop, handles two applicants for the last seat correctly and without a read-then-write race.
4. **Scoring history is immutable.** `scoring` owns `Solve`, the append-only `ScoreLedgerEntry` and first blood; the leaderboard is a rebuildable projection. Corrections post new entries instead of editing history. This is the correct model for disputed results.
5. **Guest isolation is designed at the API layer.** Guests get a separate challenge shape with no description, hints, attachments or flags; the submission endpoint rejects them; guest isolation is listed in the threat model and test plan.
6. **The workflow documents are usable by developers.** End-to-end sequences cover the normal path and the failure paths (capacity exhaustion, concurrent submissions, duplicate check-in, rollback).
7. **The documentation is honest about open questions.** ADRs and the decision register separate confirmed requirements from recommendations; the review found no place where a recommendation was silently presented as a requirement.

---

## 3. Findings

Severity is judged by the effect if the issue had reached implementation.

| ID | Area | Finding | Severity | Resolution |
|---|---|---|---|---|
| F-01 | Backend / dependencies | `scoring.record_valid_solve()` and `scoring.adjust_score()` called `leaderboard.refresh_entry()`, while `leaderboard` reads from `scoring`. That is a dependency cycle between scoring and leaderboard, and every ledger mutation would have pulled the leaderboard into scoring's module boundary. | High | **Fixed.** `scoring` no longer imports `leaderboard`. The caller that owns the transaction (`submissions` for solves, the administration adjustment workflow for corrections, `challenges` for an approved hint cost) calls `leaderboard.refresh_entry()` in the same transaction. `scoring` is now a lower-level domain that depends only on `events` and `audit`. Updated in `MODULE_DEPENDENCIES.md`, `BACKEND_DESIGN.md`, `DATA_FLOW.md`, `SUBMISSION_AND_SCORING_FLOW.md`, `LEADERBOARD_FLOW.md`, `ENTITY_RELATIONSHIPS.md`, `DATABASE_ARCHITECTURE.md`, `ADR-005` and `README`. |
| F-02 | Backend / dependencies | `scoring` imported `challenges` for challenge values, while `challenges` calls `scoring` for hint costs — a second cycle. | High | **Fixed.** `scoring` receives a plain `ChallengeScoringInfo` value object (mode, base/min points, strategy key, params, prior solve count) and `challenge_id` from the caller. `scoring` imports neither `challenges` nor `leaderboard`. `ScoreStrategy.calculate(config, solve_count_before)` and the service list were updated. |
| F-03 | Backend / dependencies | `audit` referenced `accounts` for the actor while `accounts` writes audit entries — a third cycle at the leaf every module depends on. | Medium | **Fixed.** `audit` is a leaf with no domain imports; `audit.record()` takes `actor_id` and `actor_role` as primitives. `MODULE_DEPENDENCIES.md` M6 and `BACKEND_DESIGN.md` §3.10 updated. |
| F-04 | Database / scoring | The submission transaction described a row lock on the challenge inside `scoring` (or left its owner ambiguous), which conflicts with the module boundary once `scoring` no longer imports `challenges`. | Medium | **Fixed.** The row lock is optional and is taken by `submissions` through `challenges.lock_for_submission()` before scoring writes. First blood correctness rests on the partial unique index plus conditional claim, so the lock is an ordering aid, not a correctness requirement. Concurrency and transaction tables updated. |
| F-05 | Backend / dependencies | `universities` was documented as depending on `events`, although allocation arithmetic only needs the event id. | Low | **Fixed.** `universities` depends on `audit` only; `registrations` checks the event state before calling `reserve_slot()`. |
| F-06 | Security / product | Registration approval was described as activating the account in one place and required email verification in another. Approving an unverified applicant would silently bypass email ownership, and could let a typed-wrong email block the real owner or admit an impersonator to the venue. | High | **Fixed.** Canonical rule in all documents: approval issues the ticket and notification; the account becomes `ACTIVE` only after email verification, or by an audited force-activate by an administrator with `participant.manage`. Updated in `REGISTRATION_AND_VERIFICATION.md`, `USER_FLOWS.md`, `ADMINISTRATION.md`, `REGISTRATION_ARCHITECTURE.md`, `API_SPECIFICATION.md` and `BACKEND_DESIGN.md`. |
| F-07 | Security / API | Anonymous `POST /registrations` with an email that already has an account had no rule. It could re-create/overwrite an account, attach an application to someone else's account, or produce contradictory duplicate-account handling. | High | **Fixed.** Anonymous submission with an existing account email returns `409 EMAIL_ACCOUNT_EXISTS`; the applicant logs in and submits from the session, where `password` is omitted. Error code added to `API_ERROR_CONVENTIONS.md`; rule added to `API_SPECIFICATION.md`, `REGISTRATION_ARCHITECTURE.md` and `BACKEND_DESIGN.md`. |
| F-08 | Database / domain | Ticket `INVALID` appeared as a persisted status in one table and as "does not resolve / not approved" elsewhere. A persisted `INVALID` state is never reached by a transition, and including it in the active-ticket partial unique index would be inconsistent. | Medium | **Fixed.** A stored ticket moves only between `ISSUED`, `VALID`, `CHECKED_IN`, `REVOKED`. `INVALID` is a validation result for an unresolvable or unapproved reference and is recorded on the check-in attempt. Updated in `TICKETS_AND_CHECK_IN.md`, `DATA_DICTIONARY.md`, `DATA_INTEGRITY_RULES.md` (INT-62). Canonical state list stays the five named values so downstream references remain valid. |
| F-09 | Database / workflow | Ticket reissue said "new row, old revoked" without an order. The partial unique index on active `(event, registration)` can reject the insert if the old ticket is still active. | Medium | **Fixed.** Reissue revokes the old ticket first, then inserts the replacement in the same transaction. Updated in `TICKET_AND_CHECKIN_FLOW.md` §6 and `DATA_INTEGRITY_RULES.md` INT-67. |
| F-10 | Database / diagrams | The ER diagram marked `first_bloods.challenge_id` as `FK_UK` and the relationship table said unique `(challenge_id)`, while the actual rule is a partial unique index where `voided_at IS NULL` (voided first bloods are kept). | Low | **Fixed.** ER diagram, relationship table and `DATA_DICTIONARY.md` now show the partial unique index and nullable `voided_at`. |
| F-11 | API documentation | `GET /me/ticket` was listed twice in `API_SPECIFICATION.md` (endpoint section and the summary table). | Low | **Fixed.** Duplicate summary row removed; the endpoint is defined once in §3. |
| F-12 | Planning / owner authority | Two behaviours that materially affect participants had no decision ID: whether a scoreboard freeze is used (FR-EVENT-05 is kind P) and how long personal data is retained (stated as a proposal in `DATA_PROTECTION.md` §6). | Medium | **Fixed.** Added as open decisions D-14 and D-15 in `DECISION_REGISTER.md` and [OWNER_DECISIONS.md](OWNER_DECISIONS.md), cross-referenced from `REQUIREMENTS.md` and `DATA_PROTECTION.md`. |
| F-13 | Documentation consistency | The hint-cost path was named in the scoring design but the calling transaction was not written down once `scoring` stopped refreshing the projection; an implementer could have written the ledger entry without refreshing the board. | Low | **Fixed.** The three ledger-mutating paths and their callers are now an explicit closed list in `MODULE_DEPENDENCIES.md` §2.1 and `BACKEND_DESIGN.md` §5, with a required test. |

No issue was found that requires a new technology, a service split or a rewrite of the API contract.

---

## 4. Area reviews

### A. System architecture

- **Separation:** React SPA behind `/api/v1/`, Django API as the only client of PostgreSQL, QR scanned by an operator through the admin interface. Appropriate.
- **Modular monolith:** justified. One deployable unit, one database, one team, one event at a time but multiple events over the product lifetime. Splitting scoring or submissions into a separate service would add deployment and consistency cost with no benefit at this scale.
- **Multi-event support:** every event-scoped table carries `event_id` directly or through its parent; quotas, challenges, rules, tickets and results are all event-scoped. A second competition is a new `events` row, not a migration.
- **Unnecessary complexity:** none in the core. Redis and Celery are correctly optional and deferred; live challenges are isolated from the main application by design (ADR-009) and are an owner decision (D-09).
- **Weakness addressed:** the dependency graph had cycles (F-01 to F-03), now removed.

### B. Backend architecture

- **Ownership:** each rule has one owner: `challenges` owns flags and match logic, `submissions` owns the attempt log and the submission transaction, `scoring` owns solves, ledger and first blood, `leaderboard` owns the projection and ranking, `registrations` owns registration state and tickets, `universities` owns capacities, `events` owns state transitions, `accounts` owns identity and sessions, `audit` owns the log, `administration` composes admin workflows without owning models.
- **Service layer:** workflows are services called by thin views. No business rule belongs in a view or serializer. This is consistent across `BACKEND_DESIGN.md`.
- **Modules:** the ten applications are right-sized. `administration` as a composition layer with no models avoids a "god app" while keeping admin endpoints from importing each other.
- **Authorization:** enforced in permission classes for function-level access and in services/selectors for object-level and state guards. The deny-by-default rule and the permission-code catalogue (20 codes) are coherent. The specific role bundles await D-10.
- **Transactions:** the transaction boundary is on the operation, not on the model: submit flag, approve registration, reserve slot, check in, adjust score. F-04 clarified lock ownership; F-01/F-02 removed cross-module projection calls.
- **Remaining risk:** the import-linter is described but does not exist until the implementation phase. [IMPLEMENTATION_READINESS.md](IMPLEMENTATION_READINESS.md) records it as a condition.

### C. Frontend architecture

- **Organisation:** route tree by audience (public, competitor, guest, admin), feature folders, a single API client, typed API contracts, server state managed explicitly.
- **Guest and competitor experience:** the frontend renders what the API returns; it does not decide whether a guest may see a challenge. If the backend refuses, the UI shows the refusal.
- **Admin separation:** admin routes and layouts are separate from participant routes. This is a usability boundary, not a security boundary; the backend enforces permissions on every admin endpoint.
- **Authentication state:** the session info comes from `GET /auth/session` (or equivalent); the frontend does not store credentials in local storage under the recommended session-cookie design. The exact flow depends on D-02.
- **Route protection:** guards redirect unauthenticated users, but every data request still relies on the API refusing unauthorised access.
- **Live updates:** polling first (ADR-007); the client API is written so the transport can be swapped for SSE without changing feature code. Depends on D-08.
- **Error handling:** the error envelope with `code`, `message`, `details` maps to form errors and status messages. Rate limit and capacity responses have specific UI paths (guest offer, contact route).
- **No frontend-only security controls** were found. The only things kept in the browser are display preferences and a CSRF token, which is not a security decision by itself.

### D. Database architecture

- **Entity ownership:** each table has one owning application, recorded in the ownership table.
- **Constraints:** duplicates are prevented in the database (solve, active first blood, active ticket, successful check-in, registration number per university/event, hint unlock, email).
- **Indexing:** unique and foreign-key indexes are listed; leaderboard and feed indexes cover the hot reads.
- **History:** solves, ledger entries, submissions, first bloods, check-ins, audit and result snapshots are append-only or never hard-deleted. Correct for dispute handling.
- **Derived data:** leaderboard rows and counter columns are projections with rebuild paths and consistency checks; the ledger is authoritative for points.
- **Concurrency:** the critical paths were checked against PostgreSQL `READ COMMITTED`: last-seat reservation, duplicate solve, first blood, concurrent decision on one registration, duplicate submission request, check-in, reissue. All have either a unique/partial-unique constraint, a conditional update or an explicit row lock. The fixes F-04 and F-09 close the two gaps found.
- **Duplicate data:** display name/university snapshots on leaderboard entries are intentional and documented as snapshots; they do not affect scoring correctness.
- **Limitation:** indexes and query plans cannot be validated without a schema and data. The performance risks in the risk assessment stay until a prototype is measured.

### E. API architecture

- **Organisation:** resource areas under `/api/v1/`; admin endpoints under `/api/v1/admin/`.
- **Versioning:** URL path versioning; contract documented in `API_SPECIFICATION.md` and permissions in `API_PERMISSIONS.md`.
- **Request/response shapes:** defined for every endpoint, with a shared error envelope and pagination envelope.
- **Object-level authorization:** stated per endpoint and repeated as rules in the services.
- **Validation:** serializers validate shape; services validate state, uniqueness, capacity and eligibility. The frontend never sends `points`, `status`, `role` or totals; extra fields are rejected.
- **Pagination and rate limiting:** pagination on list endpoints; limits per competitor/challenge and per account. The review notes that DRF's default throttle storage is not atomic under concurrency — accepted as a fairness/abuse control, not a security boundary; submit-flag duplicate protection relies on the database.
- **Independent development:** the contract is complete enough to stub with fixtures. The one change (F-07 error code and F-11 deduplication) is applied.

### F. Security architecture

- **Authentication:** Argon2id confirmed; session cookie with CSRF recommended under D-02; MFA optional, admin MFA recommended. Controls exist in `AUTHENTICATION_DESIGN.md` and `SECURITY_BOUNDARIES.md`.
- **Guest isolation:** enforced at the serializer/selector level (separate public challenge shape) and by permission classes on submission, attachment and hint endpoints. Strong.
- **Competitor permissions:** eligibility is a server check (account active, registration approved, event accepting, challenge open).
- **Administrative permissions:** 20 permission codes with deny-by-default and object rules (not self, threshold, audit). The role-bundle model awaits D-10; the code-level model is enforceable either way.
- **Challenge confidentiality and flags:** flags are only compared server-side; never returned; attempts store a hash/truncation; API refuses extra fields.
- **Scoring integrity:** append-only ledger, server-side points, first blood via constraint, audited corrections, consistency check before publication.
- **Files:** private storage, access checks on each download, no direct public URLs (ADR-008).
- **Registration abuse:** rate limits, capacity reservation before review, duplicate checks, existing-account rule (F-07), identity documents in private storage with restricted read and retention (D-15). No anti-automation CAPTCHA is required by the requirements; email verification plus manual review is the control.
- **Tickets:** random opaque references, server-side validation, single-use check-in, revocation, audit. A leaked QR image can be used by someone else before the owner checks in; this is inherent to bearer QR codes and is mitigated by the operator checking the registration name at the door and by revocation/reissue (D-11).
- **Live challenge isolation:** boundary and integration points documented; deployment design is out of scope until D-09.
- **Controls enforceable by the backend:** every security control found is server-side. The frontend hides elements but is not relied on.

---

## 5. Critical workflow validation

Each workflow was traced from request to committed state, including failure and concurrency paths.

### 5.1 Registration and allocation — validated, with conditions

- Competitor and guest registration are separate resources/audiences with separate counters. Confirmed.
- Quotas: KIUT 5 competitor / unlimited guest; other universities 5 competitor / 10 guest; configurable and never hard-coded. Confirmed across the documents.
- Competitor exhaustion offers guest registration when guest capacity is available; the offer requires a new explicit guest request (no silent audience switch). Confirmed.
- Hybrid approval: atomic reservation, then manual review. Confirmed.
- Oversubscription: the conditional update with limit check plus an allocation-row lock for decisions and a check constraint backstop. Correct under `READ COMMITTED`; verified the second of two applicants for the last seat gets `COMPETITOR_CAPACITY_FULL` and no registration row.
- Rejection/cancellation/expiry: rejection and cancellation release the slot and revoke an active ticket in the same transaction. D-07 (accepted 2026-12-15) fixes the 72-hour review window, automatic expiry, release rules, reapplication and the bounded audited 48-hour extension.
- Edge cases added by the review: existing account with anonymous request (F-07); existing account with unverified email resumes verification; duplicate registration for the same event; duplicate registration number within university/event; applicant cancelling after approval (D-07); allocation lowered below reserved count (refused unless forced with audit); university deactivated with reservations (refused by the service); two administrators deciding the same application (one wins, other `409 ALREADY_DECIDED`).
- Resolved by approval: the reduced field list and document requirement (D-05, accepted) and the cancellation/expiry policy (D-07, accepted). D-16 (registration without a university) remains open.

### 5.2 Competitor and guest separation — validated

- Traced guest access to challenges: public challenge shape excludes description, hints, attachments, flags and live connection details; the API denies hint/attachment/flag/flag-submission routes to guests. Direct API requests are refused by permission classes plus service guards, not just hidden in the SPA.
- Guest registration is tied to the guest role for the event; a guest cannot register a submission or solve.
- Edge case: a guest who is also an administrator is handled by the admin role path, with permission checks; a guest cannot become a competitor without a competitor registration and approval.
- No gap found.

### 5.3 Flag submission and scoring — validated

- The actor is taken from the authenticated session, never from the request body. Event state and server deadline are checked before matching. Challenge availability (published, window, active event) is checked through `challenges`. Matching is done by `challenges.match_flag()`. Duplicate solve is stopped by the unique constraint, translated to `ALREADY_SOLVED`. Points are computed on the server from the scoring rule and the solve count. First blood is claimed once by a conditional insert/update backed by the partial unique index. The ledger entry and solve are written in one transaction.
- Duplicate HTTP requests and retries: a repeated request from an already-solved competitor gets `ALREADY_SOLVED` and writes an attempt row; it cannot post a second ledger entry. A timeout after commit leaves the solve committed and the re-sent request refused. Concurrent first submissions from two users are handled by the unique claim plus optional challenge lock (F-04). No idempotency key is required because the natural key `(challenge, user)` is the idempotency guard; the admin correction endpoint uses an explicit idempotency key or a client reference to prevent a double-submitted manual adjustment.
- The closed list of ledger-mutating callers (F-13) ensures no path forgets the projection refresh.
- D-03 (logarithmic dynamic scoring with frozen awards) and D-06 (free hints, no point deduction in the first release) are accepted.

### 5.4 Leaderboard — validated, with conditions

- Standings are built from the ledger and solves, never from client data.
- Ranking inputs: total points, solved count, last scoring time; the tie-break is fixed by D-04 (accepted): total points → solve count → earlier time the final total was reached.
- Dynamic scoring does not rewrite history: each solve records the points awarded at solve time in the ledger and the scoring context; the default model freezes the value at solve time. Retroactive revaluation is allowed only through a separate audited ledger operation (D-03).
- Public activity exposes display name, university and solve metadata only, per D-13; email, student numbers and documents are never public.
- Projection staleness is detected by the consistency check and rebuild; the risk is tracked as AR-09.

### 5.5 QR tickets and check-in — validated after fixes

- Ticket uniqueness: random opaque reference with a unique constraint; one active ticket per registration enforced by a partial unique index. Reissue can no longer collide with it (F-09).
- QR authenticity: the QR carries the ticket reference; validation is server-side against the database, never a decode-only check. A forged or unknown reference is refused with `INVALID`.
- Ownership: `/me/ticket` returns only the caller's ticket; the payload is not guessable and is never enumerable.
- Approval required: check-in joins the registration and refuses unless `APPROVED`; rejection/cancellation revokes the ticket in the same transaction.
- Duplicate check-in: a conditional update plus a partial unique index on successful check-ins; the second attempt is recorded as `ALREADY_CHECKED_IN`.
- Revocation/reissue: `ticket.manage`, mandatory reason, audited; D-11 (accepted) forbids normal reissue of a checked-in ticket and requires Super Administrator authorization, a reason, a second approver and full audit for any correction after check-in.
- Authorization: check-in requires a check-in permission; the operator is recorded. Audit records check-in and every administrative action.
- Edge case added: database restore could resurrect a revoked/used ticket; the recovery procedure must re-verify (INT-78 and DATA_PROTECTION §7). This is an operational risk (AR-15).

### 5.6 Competition lifecycle — validated, with conditions

- The nine states and allowed transitions are enforced by `events.transition_event()` in one transaction with a row lock, read-current-state, validate, update and audit. Invalid transitions return `INVALID_TRANSITION`.
- Registration open/closed: registration submission and guest fallback check `accepts_registrations(event)`; transitions out of `REGISTRATION_OPEN` stop new submissions.
- Competition opening/closing: `ACTIVE` opens challenge access and submissions; `accepts_submissions` is checked at submission time against state and server clock.
- Challenge availability: per-challenge publish state and open/close window, checked on every challenge read and submission.
- Submission deadline: server clock only; a client timestamp is never used.
- Closing and results: closing stops submissions; publication runs the consistency check (ledger vs projection vs solve award entries) and blocks or requires an audited override on mismatch; results are snapshotted at publication.
- `FROZEN` semantics are fixed by D-14 (accepted): optional per event, default OFF; when enabled it hides the live leaderboard and live solve feed from competitors and guests while submissions and scoring continue and administrators keep the live view; results appear at publication.

---

## 6. Consistency cleanup performed

- Removed all three dependency cycles and the superseded `award_solve` / `record_solve` calls from the scoring data flows.
- Made account activation, email verification and approval agree across module, flow, workflow, API and backend documents.
- Added the existing-account rule and the `EMAIL_ACCOUNT_EXISTS` error code.
- Clarified `INVALID` as a validation result, updated the ticket status definition and the integrity rule.
- Fixed reissue ordering, first-blood partial unique annotations, the ER diagram and the duplicate endpoint row.
- Standardised ownership statements: `Solve` belongs to `scoring`; `submissions` owns the attempt log and the submission transaction; projections are refreshed by the caller.
- Added D-14 and D-15 instead of inventing answers for freeze behaviour and retention.

All relative links were checked after the edits (see section 8).

---

## 6a. Decision finalization addendum (2026-12-15)

The project owner approved D-01 to D-15. The documentation was synchronized to the accepted decisions: decision register and owner decision record updated to `ACCEPTED`, ADRs 002/003/004/005/006/007/008/009/010 updated to `Accepted` (ADR-006 formula replaced with a true deterministic logarithmic decay formula), all modules, workflows, API, database, security, testing, product and planning documents aligned, D-16 opened for registration without a university, and the finalization report written. See [DECISION_FINALIZATION_REPORT.md](../reviews/DECISION_FINALIZATION_REPORT.md).

---

## 7. What this review did not verify

- **No code, schema, migration or query plan exists**, so no index, lock behaviour or query performance was measured. Concurrency reasoning is based on PostgreSQL's documented `READ COMMITTED` behaviour and the constraints described, not on a running system.
- **No load test.** Polling load during a live event (D-08) and the event-day database capacity remain estimates until a prototype is measured.
- **No deployment or live-challenge design**, by scope (D-09 and Task 03 restrictions).
- **No legal review** of retention or privacy (D-15, D-13).

---

## 8. Verification of the documentation after edits

- All Markdown relative links across the repository resolve to existing files.
- Every Mermaid block opens with a supported diagram type and is fenced correctly.
- Every file starts with one H1 and contains no placeholder text.
- Consistency greps found no remaining references to the removed dependency edges, the old scoring call names, the old approval-activates-account wording, or a persisted `INVALID` ticket status.
- `git status` before commit contained only the intended documentation files.

---

## 9. Conclusion

The architecture is coherent enough for implementation to start: the owner approved D-01 to D-15 on 2026-12-15 and the documentation is synchronized to them. No technical finding is left unresolved. The only open product question is D-16 (registration without a university), which affects one registration path. Engineering prerequisites (test runner, CI, import linter, contract check), deployment design and the external legal/privacy review remain before a real event.
