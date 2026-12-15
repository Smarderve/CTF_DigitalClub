# Implementation Phases — KIUT Cyber CTF

Ordered phases for the build. Each phase has a goal, a scope, the requirements it covers and the conditions to enter and exit. Phases map to the milestones in [ROADMAP.md](ROADMAP.md).

**Rules for every phase**

- Read the linked module and security documents before coding.
- An open decision (`D-xx`) blocks the phase part that depends on it. Build the parts that the decision does not affect, or wait for the decision. Do not guess.
- A phase is done only when its tests pass and the documentation matches the code.
- Do not start a phase until the previous phase's exit criteria are met.

---

## Phase 0 — Documentation foundation (complete)

**Goal:** a complete, consistent documentation set.

**Scope:** the documents in [docs/README.md](../README.md).

**Exit:** consistency checklist passes; all links resolve; committed. No code.

---

## Phase 1 — Project skeleton and backend baseline

**Goal:** a runnable Django and DRF backend skeleton connected to PostgreSQL.

**Blocks:** D-02 (authentication settings), D-01 (confirms the custom backend).

**Scope**

- Create the Django project and the ten applications from [BACKEND_ARCHITECTURE.md](../architecture/BACKEND_ARCHITECTURE.md), following [PROJECT_STRUCTURE.md](../development/PROJECT_STRUCTURE.md).
- Settings split by environment; secrets from environment variables, never committed.
- PostgreSQL connection; database created.
- Password hasher Argon2id configured as the first hasher.
- Session and CSRF settings if D-02 is Option A; DRF authentication classes per D-02.
- `/api/v1/` router; error response envelope; request ID in logs.
- Health endpoint with no sensitive data.
- Test runner, linter, type checks and migration checks wired as documented commands.
- Do not add Redis or Celery in this phase unless a later phase needs them.

**Covers:** C-03, C-15, SR-01, SR-08, MR-01, MR-03.

**Exit**

- The server starts locally on `127.0.0.1`.
- A test hits the health endpoint and passes.
- `manage.py check` and migration checks pass.
- The base test suite runs in CI-like conditions locally.

---

## Phase 2 — Accounts and authentication

**Goal:** a person can own an account and sign in securely.

**Scope:** see [AUTHENTICATION.md](../modules/AUTHENTICATION.md).

- User model with email as the login identifier; account states `PENDING_VERIFICATION`, `ACTIVE`, `SUSPENDED`, `DEACTIVATED`.
- Email verification, login, logout, password change, password recovery with single-use time-limited token.
- Login rate limiting and lockout or progressive delay; not only DRF throttling.
- Session invalidation on logout and on password change.
- Administrator second factor as required by SR-AUTH-07; the exact factor type is confirmed during the phase.
- Account lifecycle actions in administration with audit entries.

**Covers:** FR-AUTH-01 to FR-AUTH-07, SR-03, SR-04, SR-07.

**Exit:** AU tests in [SECURITY_TESTING.md](../security/SECURITY_TESTING.md) pass; a suspended account cannot authenticate; a password change invalidates other sessions.

---

## Phase 3 — Universities, allocations and registration

**Goal:** a person can apply for the event as a competitor or guest, and an administrator can review the application.

**Blocks:** D-05 (fields), D-07 (cancellation and expiry).

**Scope**

- University records and per-audience allocations; default policy loaded as data, not code.
- Allocation editing, including the rule for reducing capacity below occupied slots.
- Competitor registration flow and guest registration flow.
- Atomic slot reservation; full-quota behaviour: guest fallback for competitors, then the contact message; never a silent rejection.
- Review queue, verification record, approve, reject with reason, notification.
- Registration state machine with the canonical states.
- Release on cancellation or rejection per D-07; expiry job only if D-07 requires it.

**Covers:** FR-REG-01 to FR-REG-09, FR-ALLOC-01 to FR-ALLOC-07, IR-02, IR-03.

**Exit:** RQ tests pass, including concurrent submissions for the last slot; both-full path shows the contact message; quota values change without a code change.

---

## Phase 4 — Competition lifecycle and configuration

**Goal:** an administrator can create and configure an event and move it through its states.

**Scope:** see [COMPETITION_LIFECYCLE.md](../product/COMPETITION_LIFECYCLE.md).

- Event configuration: name, dates, registration window, freeze window setting, announcements flag, required registration fields.
- Nine states and guarded transitions; every transition checks the current state on the server.
- Deadline enforcement on the server for registration, submissions and event close.
- State changes recorded in the audit log with the acting administrator.

**Covers:** FR-EVENT-01 to FR-EVENT-06, FR-ANN-01, FR-ANN-02.

**Exit:** invalid transitions are rejected by the API; a closed event rejects new submissions; the event can reach `RESULTS_PUBLISHED`.

---

## Phase 5 — Challenges, categories, hints and files

**Goal:** administrators can prepare challenges and competitors can browse and open them.

**Blocks:** D-06 (hint policy), D-12 (attachments), D-09 (only for live challenges).

**Scope:** see [CHALLENGE_ENGINE.md](../modules/CHALLENGE_ENGINE.md).

- Categories with create, rename, edit and protected removal.
- Challenges with name, description, category, difficulty, point value, availability and publication status as separate flags.
- Attachment upload: type, size and content validation; private storage outside the web root; authenticated download; no direct public path.
- Flags stored server-side; no endpoint returns a flag.
- Hints: model supports free, limited and point-cost modes.
- Challenge creation and change history.
- Guest view returns public metadata only.
- Static challenges complete in this phase; live challenges only if D-09 is confirmed and in scope.

**Covers:** FR-CHAL-01 to FR-CHAL-07, FR-HINT-01, SR-06, GI tests.

**Exit:** GI tests pass; a guest calling competitor endpoints is refused; attachment access tests (FA) pass; no response body contains a flag.

---

## Phase 6 — Submissions, scoring and first blood

**Goal:** a competitor can submit a flag and the ledger records the result exactly once.

**Blocks:** D-03 (dynamic formula), D-04 (tie-break only affects the leaderboard, see Phase 7).

**Scope:** see [SUBMISSION_AND_FLAG_VALIDATION.md](../modules/SUBMISSION_AND_FLAG_VALIDATION.md) and [SCORING_AND_FIRST_BLOOD.md](../modules/SCORING_AND_FIRST_BLOOD.md).

- Submission pipeline: authentication, account state, registration approval, event accepting, challenge availability, flag comparison.
- Client-supplied score, points, rank, user ID and solved fields ignored or rejected.
- Attempt records for valid and invalid submissions; per-competitor and per-challenge rate limits.
- Score ledger: append-only entries with competitor, challenge, points, cause, timestamp, scoring context.
- Fixed scoring; dynamic scoring after D-03.
- First blood claim inside the solve transaction plus a unique constraint.
- Unique solve per competitor and challenge.
- Administrative adjustment workflow that never edits a historical ledger entry.

**Covers:** FR-SUB-01 to FR-SUB-08, FR-SCORE-01, 02, 04, 05, 06, 08, IR-01, IR-04.

**Exit:** FV and SI tests pass, including concurrent correct submissions for one first blood; a duplicate solve gets no extra points; the ledger cannot be modified through the API.

---

## Phase 7 — Leaderboard and live activity

**Goal:** an accurate leaderboard for competitors and guests.

**Blocks:** D-04 (tie-break), D-08 (transport), D-13 (public display).

**Scope:** see [LEADERBOARD.md](../modules/LEADERBOARD.md).

- Projection rebuilt from the ledger; the ledger is the source of truth.
- Rank, display name, score, solved count, solve activity and first blood per visibility rules.
- Tie-break per D-04.
- Freeze window behaviour and final results snapshot.
- Live update via the transport chosen in D-08; polling until confirmed.
- Field filtering per D-13.

**Covers:** FR-LB-01 to FR-LB-07, PR-01.

**Exit:** the projection matches a full ledger recomputation; guest responses contain only approved fields; the leaderboard meets the response-time target under a load test.

---

## Phase 8 — Tickets and check-in

**Goal:** approved attendees receive a ticket, and staff check them in at the venue.

**Blocks:** D-11 (revocation and replacement).

**Scope:** see [TICKETS_AND_CHECK_IN.md](../modules/TICKETS_AND_CHECK_IN.md).

- Ticket issue on approval, one per attendee per event, unique unguessable identifier.
- QR display in the attendee's account; payload contains no personal data and is not an identity claim.
- Backend validation endpoint for authorised operators; states `ISSUED`, `VALID`, `CHECKED_IN`, `REVOKED`, `INVALID`.
- Single-use check-in with timestamp and operator; duplicate attempt refused and reported clearly.
- Ticket status follows registration status: a rejected or unapproved registration has no valid ticket.
- Revocation and reissue per D-11.

**Covers:** FR-TICKET-01 to FR-TICKET-07.

**Exit:** TK tests pass, including a duplicate check-in and a ticket for a rejected registration; the ticket page loads on a phone.

---

## Phase 9 — Administration, audit and announcements

**Goal:** the full administrative system operates the event with separated permissions.

**Blocks:** D-10 (roles and boundaries).

**Scope:** see [ADMINISTRATION.md](../modules/ADMINISTRATION.md).

- The 22 administrative modules with the workflows documented there.
- Permission checks from the codes in [USER_ROLES_AND_PERMISSIONS.md](../product/USER_ROLES_AND_PERMISSIONS.md); roles as permission bundles.
- Audit log for privileged actions and security events; no passwords, flags, tokens or session identifiers in entries.
- Announcements: publish, edit, unpublish; visibility per audience.
- Score correction workflow; challenge publish workflow; registration review workflow.

**Covers:** FR-ADMIN-01 to FR-ADMIN-05, FR-ANN-01, FR-ANN-02, SR-07.

**Exit:** each privileged endpoint refuses a user without the permission; an audit entry exists for each privileged action in the tests.

---

## Phase 10 — Frontend application

**Goal:** the React and TypeScript application for all three user categories.

**Scope:** see [FRONTEND_ARCHITECTURE.md](../architecture/FRONTEND_ARCHITECTURE.md).

Build the frontend in slices tied to the API areas, not in one pass:

1. Public pages, login, registration and account activation.
2. Competitor dashboard, challenge list and details, attachments, hints, flag submission, profile, ticket.
3. Guest spectator dashboard, public leaderboard and activity.
4. Administrative dashboard modules, built after their backend phase.

The interface uses the API only. It never decides scores, permissions, availability or correctness. Every list has loading, empty and error states. Layouts work on laptop and phone.

**Exit:** critical user journeys pass an end-to-end test; hidden UI elements are not the only guard for any action.

---

## Phase 11 — Security verification and rehearsal

**Goal:** evidence that the platform is ready for a real event.

**Scope**

- Run every test group in [SECURITY_TESTING.md](../security/SECURITY_TESTING.md) that applies. The LC group applies only when live challenges exist.
- Dependency and secret scanning.
- Manual review of authentication, authorisation, file handling and scoring.
- Backup and restore test ([DATA_PROTECTION.md](../security/DATA_PROTECTION.md)).
- A full rehearsal event from creation to `RESULTS_PUBLISHED`.

**Exit:** no open high-severity findings; the rehearsal completes without a manual database fix; the runbook and the decision register are updated.
