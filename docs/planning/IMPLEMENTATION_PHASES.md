# Implementation Phases — KIUT Cyber CTF

Ordered phases for the build. Each phase has a goal, a scope, the requirements it covers and the conditions to enter and exit. Phases map to the milestones in [ROADMAP.md](ROADMAP.md).

**Rules for every phase**

- Read the linked module and security documents before coding.
- Decisions D-01 to D-15 are **accepted**; implement them as written. Do not reverse or weaken them.
- The only open decision is **D-16** (registration without a university). It affects only the no-university registration path in Phase 3; do not invent a policy.
- Decisions D-09 (live challenges), D-08 alternatives (SSE/WebSocket), D-06 paid hints and D-12 public archives are **outside the first release**.
- A phase is done only when its tests pass and the documentation matches the code.
- Do not start a phase until the previous phase's exit criteria are met.

---

## Phase 0 — Documentation foundation (complete)

**Goal:** a complete, consistent, approved documentation set.

**Scope:** the documents in [docs/README.md](../README.md); decision finalization D-01 to D-15.

**Exit:** consistency checklist passes; all links resolve; decisions accepted and committed; finalization report written. No code.

---

## Phase 1 — Project skeleton and backend baseline

**Goal:** a runnable Django and DRF backend skeleton connected to PostgreSQL.

**Depends on:** accepted D-01 (custom engine) and D-02 (session authentication); engineering setup below.

**Scope**

- Create the Django project and the ten applications from [BACKEND_ARCHITECTURE.md](../architecture/BACKEND_ARCHITECTURE.md), following [PROJECT_STRUCTURE.md](../development/PROJECT_STRUCTURE.md).
- Settings split by environment; secrets from environment variables, never committed.
- PostgreSQL connection; database created.
- Password hasher Argon2id configured as the first hasher.
- Session and CSRF settings per D-02: `HttpOnly`, `Secure` in production, `SameSite=Lax`, CSRF middleware enabled, database-backed session store, idle and absolute expiry.
- `/api/v1/` router; error response envelope; request ID in logs.
- Health endpoint with no sensitive data.
- Test runner, linter, type checks, migration checks, import linter and API contract check wired as documented commands.
- Do not add Redis or Celery in this phase unless a later phase needs them.

**Covers:** C-03, C-15, SR-01, SR-05, SR-08, MR-01, MR-03.

**Exit**

- The server starts locally on `127.0.0.1`.
- A test hits the health endpoint and passes.
- `manage.py check` and migration checks pass.
- The base test suite runs in CI-like conditions locally.
- The import linter enforces the dependency rules.

---

## Phase 2 — Accounts and authentication

**Goal:** a person can own an account and sign in securely.

**Scope:** see [AUTHENTICATION.md](../modules/AUTHENTICATION.md), [AUTHENTICATION_DESIGN.md](../security/AUTHENTICATION_DESIGN.md).

- User model with email as the login identifier; account states `PENDING_VERIFICATION`, `ACTIVE`, `SUSPENDED`, `DEACTIVATED`.
- Email verification, login, logout, password change, password recovery with single-use time-limited token.
- Django server-side sessions with CSRF protection on every state-changing request; session rotation on login and privilege change; session invalidation on logout and password change; idle and absolute expiry (D-02).
- Login throttling per IP and per account; generic errors that do not expose account existence.
- MFA mandatory for every administrator account (D-02, D-10); enrolment before first privileged action; recovery codes hashed.
- Profile: display name (defaults to full name) and public-listing opt-out preference (D-13).
- Account lifecycle actions in administration with audit entries (force-activate with `participant.manage`, suspension, reinstatement).

**Covers:** FR-AUTH-01 to FR-AUTH-08, SR-03, SR-04, SR-07.

**Exit:** AU tests in [SECURITY_TESTING.md](../security/SECURITY_TESTING.md) pass; a suspended account cannot authenticate; a password change invalidates other sessions; an administrator without MFA cannot reach privileged actions.

---

## Phase 3 — Universities, allocations and registration

**Goal:** a person can apply for the event as a competitor or guest, and an administrator can review the application.

**Open item:** D-16 affects only the path for a person without a university; keep the D-05 fields until decided.

**Scope**

- University records and per-audience allocations; default policy loaded as data, not code.
- Allocation editing, including the rule for reducing capacity below reserved slots.
- Competitor registration flow with D-05 fields: full name, email, password, university, student ID/registration number, consent.
- Guest registration flow with D-05 fields: full name, email, password, university, consent.
- No college/faculty, department, year of study, programme or phone by default; identity document only when the event specifically requires it.
- Atomic slot reservation; full-quota behaviour: guest fallback for competitors, then the contact message; never a silent rejection.
- Existing-account rule: `409 EMAIL_ACCOUNT_EXISTS`; submit from session without password.
- Review queue, verification record, approve, reject with reason, notification; verification and approval in separate role bundles.
- Registration state machine with the canonical states.
- D-07 lifecycle: 72-hour review window; automatic expiry of stale `SLOT_RESERVED`/`UNDER_REVIEW`; scheduled `release_stale_reservations` job; cancellation/rejection/expiry release rules; release-and-revoke-ticket rules; reapplication while registration is open; audited 48-hour extension.
- Atomic slot release and oversubscription prevention.

**Covers:** FR-REG-01 to FR-REG-10, FR-ALLOC-01 to FR-ALLOC-07, IR-02, IR-03.

**Exit:** RQ tests pass, including concurrent submissions for the last slot and expiry release; both-full path shows the contact message; quota values change without a code change; expired reservations release capacity.

---

## Phase 4 — Competition lifecycle and configuration

**Goal:** an administrator can create and configure an event and move it through its states.

**Scope:** see [COMPETITION_LIFECYCLE.md](../product/COMPETITION_LIFECYCLE.md).

- Event configuration: name, dates, registration window, submissions window, scoreboard-freeze setting (default OFF, D-14), announcements flag, required registration fields (D-05), whether identity documents are required.
- Nine states and guarded transitions; every transition checks the current state on the server.
- `FROZEN` is distinct from `ARCHIVED`: in `FROZEN`, submissions continue, scoring continues, live leaderboard and live solve feed are hidden from competitors and guests, administrators keep the live view; results become visible at publication.
- Deadline enforcement on the server for registration, submissions and event close.
- State changes recorded in the audit log with the acting administrator.

**Covers:** FR-EVENT-01 to FR-EVENT-06, FR-ANN-01, FR-ANN-02.

**Exit:** invalid transitions are rejected by the API; a closed event rejects new submissions; submissions are accepted during `FROZEN`; the event can reach `RESULTS_PUBLISHED` and `ARCHIVED`.

---

## Phase 5 — Challenges, categories, hints and files

**Goal:** administrators can prepare static challenges and competitors can browse and open them.

**Scope:** see [CHALLENGE_ENGINE.md](../modules/CHALLENGE_ENGINE.md).

- Categories with create, rename, edit and protected removal.
- Challenges with name, description, category, difficulty, point value, scoring mode, availability and publication status as separate flags.
- Static challenges only (D-09); the `LIVE` delivery type is not enabled in the first release.
- Attachment upload: type, size and content validation; private storage outside the web root; authenticated download; no direct public path; access only for eligible competitors in `ACTIVE`/`FROZEN` (D-12).
- Flags stored server-side; no endpoint returns a flag.
- Hints (D-06): free, configurable per-challenge access limits, released by `hint.manage`; competitors only; guests refused; no point deduction and no ledger entry; server-side access authorisation recorded in `hint_unlocks`.
- Challenge creation and change history.
- Guest view returns public metadata only.
- Archive handling: on `ARCHIVED`, remove original attachments from active storage; backups expire under the documented cycle; sanitized exports only (D-12).

**Covers:** FR-CHAL-01 to FR-CHAL-08, FR-HINT-01, FR-HINT-02, SR-06, GI tests.

**Exit:** GI tests pass; a guest calling competitor endpoints is refused; attachment access tests (FA) pass; no response body contains a flag; hints never appear for guests; archived events serve no original attachments.

---

## Phase 6 — Submissions, scoring and first blood

**Goal:** a competitor can submit a flag and the ledger records the result exactly once.

**Scope:** see [SUBMISSION_AND_FLAG_VALIDATION.md](../modules/SUBMISSION_AND_FLAG_VALIDATION.md) and [SCORING_AND_FIRST_BLOOD.md](../modules/SCORING_AND_FIRST_BLOOD.md).

- Submission pipeline: authentication, account state, registration approval, event accepting (including `FROZEN`), challenge availability, flag comparison.
- Client-supplied score, points, rank, user ID and solved fields ignored or rejected.
- Attempt records for valid and invalid submissions; per-competitor and per-challenge rate limits.
- Score ledger: append-only entries with competitor, challenge, points, cause, timestamp, scoring context.
- Fixed scoring: constant configured value.
- Dynamic scoring (D-03): deterministic logarithmic decay between `initial_points` and `minimum_points` from `solve_count_before` with `decay_span`, Decimal precision and half-up rounding; frozen award in the immutable ledger entry; rule changes apply to future solves only; exceptional retroactive change only as audited `RULE_REVALUATION` entries; unit tests for the boundaries.
- First blood claim inside the solve transaction plus a partial unique index.
- Unique solve per competitor and challenge.
- Administrative adjustment workflow that never edits a historical ledger entry; mandatory reason and audit; second authorised approval above 10% of the current leader's score and after results publication; requester cannot approve own request.
- Score-ledger consistency check before publication.

**Covers:** FR-SUB-01 to FR-SUB-08, FR-SCORE-01 to FR-SCORE-08, IR-01, IR-04.

**Exit:** FV and SI tests pass, including concurrent correct submissions for one first blood; a duplicate solve gets no extra points; the ledger cannot be modified through the API; scoring boundary tests pass; the consistency check matches the ledger.

---

## Phase 7 — Leaderboard and live activity

**Goal:** an accurate leaderboard for competitors and guests.

**Scope:** see [LEADERBOARD.md](../modules/LEADERBOARD.md).

- Projection rebuilt from the ledger; the ledger is the source of truth.
- Deterministic ranking (D-04): higher total points → higher solve count → earlier time the final total was reached; no other tie-break.
- Public display (D-13): display name, university, score, solve count, first-blood indicator, solve order and relative timing; genuine public-listing opt-out; public ranks consecutive over listed competitors only; never expose email, student number, documents, IP, session data, audit or submission contents.
- Freeze visibility (D-14): when frozen, hide live leaderboard and live solve feed from competitors and guests; administrators keep the live view; results appear at publication.
- Polling (D-08): competitor ~5 s, guest ~10 s, hidden tab ~30 s, backoff on failure; transport-independent API.
- Final results snapshot at publication after the consistency check.

**Covers:** FR-LB-01 to FR-LB-07, PR-01.

**Exit:** the projection matches a full ledger recomputation; guest responses contain only approved fields; an opted-out competitor is absent from the public board without revealing participation; the leaderboard meets the response-time target under a load test.

---

## Phase 8 — Tickets and check-in

**Goal:** approved attendees receive a ticket, and staff check them in at the venue.

**Scope:** see [TICKETS_AND_CHECK_IN.md](../modules/TICKETS_AND_CHECK_IN.md).

- Ticket issue on approval, one per attendee per event, unique unguessable identifier.
- QR display in the attendee's account; payload contains only the opaque reference (no personal data) and is not an identity claim.
- Backend validation endpoint for authorised operators (`checkin.perform`); stored states `ISSUED`, `VALID`, `CHECKED_IN`, `REVOKED`; `INVALID` is a validation result only.
- Single-use check-in with timestamp and operator; duplicate attempt returns `ALREADY_CHECKED_IN` and is refused.
- Ticket status follows registration status: a rejected or cancelled registration has no valid ticket; expiry releases the slot and revokes the ticket (D-07).
- Revocation and reissue (D-11): revoke-first replacement with `replacement_of_id` in one transaction; never reactivate an old QR token; normal reissue only for a ticket not checked in; a checked-in ticket correction requires explicit Super Administrator authorization, mandatory reason, second authorised administrator approval, full audit history and preservation of the original check-in record.

**Covers:** FR-TICKET-01 to FR-TICKET-07.

**Exit:** TK tests pass, including a duplicate check-in, a ticket for a rejected registration and the revoke-first reissue; the ticket page loads on a phone.

---

## Phase 9 — Administration, audit and announcements

**Goal:** the full administrative system operates the event with separated permissions.

**Scope:** see [ADMINISTRATION.md](../modules/ADMINISTRATION.md).

- The 22 administrative modules with the workflows documented there.
- Permission checks from the codes in [USER_ROLES_AND_PERMISSIONS.md](../product/USER_ROLES_AND_PERMISSIONS.md); eight role bundles seeded (Super Administrator, Competition Manager, Registration Verifier, Registration Approver, Challenge Manager, Scoring Administrator, Venue Check-in Operator, Auditor).
- Multiple bundles per administrator; only Super Administrators grant or revoke roles or permissions; verification and approval separate; no self-decision; `audit.read` restricted to Super Administrator and Auditor; `challenge.flag` granted individually.
- MFA required for every administrator.
- Audit log for privileged actions and security events; no passwords, flags, tokens or session identifiers in entries; document access and deletion audited.
- Announcements: publish, edit, unpublish; visibility per audience.
- Score correction workflow (reason, audit, second approval rule); challenge publish workflow; registration review workflow.

**Covers:** FR-ADMIN-01 to FR-ADMIN-05, FR-ANN-01, FR-ANN-02, SR-07.

**Exit:** each privileged endpoint refuses a user without the permission code; an audit entry exists for each privileged action and for every score adjustment; the second-approval rule works for adjustments over 10% of the current leader's score and after publication.

---

## Phase 10 — Frontend application

**Goal:** the React and TypeScript application for all three user categories.

**Scope:** see [FRONTEND_DESIGN.md](../architecture/FRONTEND_DESIGN.md) and [FRONTEND_ARCHITECTURE.md](../architecture/FRONTEND_ARCHITECTURE.md).

Build the frontend in slices tied to the API areas, not in one pass:

1. Public pages, login, registration (D-05 fields), account activation, password recovery.
2. Competitor dashboard, challenge list and details, attachments, hints, flag submission, profile with display name and public-listing opt-out, ticket.
3. Guest spectator dashboard, public leaderboard and activity (subject to D-13 and D-14).
4. Administrative dashboard modules, built after their backend phase.

The interface uses the API only. It sends credentials with the session cookie and the CSRF token on unsafe methods; it never stores auth secrets in `localStorage`; polling follows D-08. It never decides scores, permissions, availability or correctness. Every list has loading, empty and error states. Layouts work on laptop and phone.

**Exit:** critical user journeys pass an end-to-end test; hidden UI elements are not the only guard for any action; opted-out competitors do not appear on the public leaderboard.

---

## Phase 11 — Security verification and rehearsal

**Goal:** evidence that the platform is ready for a real event.

**Scope**

- Run every test group in [SECURITY_TESTING.md](../security/SECURITY_TESTING.md) that applies. The LC group does not apply in the first release because live challenges are deferred (D-09).
- Dependency and secret scanning.
- Manual review of authentication, authorisation, file handling and scoring.
- Backup and restore test, including re-applying outstanding retention deletions after a restore (D-15).
- A full rehearsal event from creation to `RESULTS_PUBLISHED` and `ARCHIVED`.
- Privacy/legal review of Tanzanian obligations completed before collecting personal data or launching.

**Exit:** no open high-severity findings; the rehearsal completes without a manual database fix; the privacy notice is published; the runbook and the decision register are updated.
