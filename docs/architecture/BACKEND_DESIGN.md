# Backend Design — KIUT Cyber CTF

Detailed backend design for the Django + Django REST Framework modular monolith. It extends [BACKEND_ARCHITECTURE.md](BACKEND_ARCHITECTURE.md) (layering, project layout, transaction rules) with the module-by-module contract: what each application owns, which services it exposes, what it must not control, and how the modules talk to each other.

**Status:** approved design reflecting decisions D-01 to D-15 (accepted 2026-12-15). Nothing is implemented. Remaining open owner decision: D-16 (registration without a university). See [ADR-001](../decisions/ADR-001-BACKEND-ARCHITECTURE.md).

---

## 1. Design rules in one page

| # | Rule |
|---|---|
| B1 | One Django project, ten focused applications under `backend/apps/`. No cross-application model writes. |
| B2 | Views do HTTP only: authenticate, validate shape with a serialiser, call **one** service, serialise the result. |
| B3 | Serialisers validate shape and format, never competition state. |
| B4 | Services own rules, state guards, object-level authorisation and transactions. Every service takes an explicit `actor`. |
| B5 | Cross-application calls use the other application's service functions. No imports from another application's `views`, `urls` or private helpers. |
| B6 | The database enforces the last line of defence: unique constraints, check constraints, foreign keys. |
| B7 | Privileged changes write an audit entry inside the same transaction, or immediately after commit where audit failure must not roll back the change. |
| B8 | Errors are typed domain exceptions mapped to the API error envelope ([API_ERROR_CONVENTIONS.md](../api/API_ERROR_CONVENTIONS.md)). |
| B9 | No critical business logic in Django signals. Signals are for side effects only, see §8. |
| B10 | Secrets and flags never appear in logs, serialisers, errors or audit entries. |

Detailed layering, project layout and the transaction table are in [BACKEND_ARCHITECTURE.md](BACKEND_ARCHITECTURE.md) §1–§6.

---

## 2. Service contract

```text
service_name(actor, target..., data) -> domain result
```

- `actor` is an explicit principal object: user id, account state, event role for the event in scope, and administrative permission codes for the event. A service must never read a thread-local or global request object.
- A service that can be called from an admin endpoint, a management command or a test checks the actor's permission itself.
- State guards and object-level checks are inside the service.
- Multi-record invariants use one `transaction.atomic()` block.
- Domain errors are raised as typed exceptions such as `CapacityExhausted`, `CompetitionClosed`, `AlreadySolved`, `TicketNotValid`, `PermissionDenied`, `StateConflict`. Views do not catch them to change the outcome; one exception handler maps them to the envelope.

### 2.1 Error class map

| Exception | HTTP status | Error code |
|---|---|---|
| `InvalidInput` | 400 | `INVALID_INPUT` / `UNEXPECTED_FIELD` |
| `NotAuthenticated` | 401 | `NOT_AUTHENTICATED` |
| `PermissionDenied` | 403 | `FORBIDDEN` / `NOT_ELIGIBLE` |
| `NotFound` (or intentionally hidden object) | 404 | `NOT_FOUND` / `NOT_AVAILABLE` |
| `StateConflict` | 409 | `COMPETITION_CLOSED`, `ALREADY_SOLVED`, `ALREADY_DECIDED`, `ALREADY_CHECKED_IN` |
| `RateLimited` | 429 | `RATE_LIMITED` |
| `PayloadTooLarge` | 413 | `PAYLOAD_TOO_LARGE` |

Full definitions: [API_ERROR_CONVENTIONS.md](../api/API_ERROR_CONVENTIONS.md).

---

## 3. Application catalogue

Each section states: Purpose · Main models · Business rules · Services owned · Exposed API · Depends on · Must not control · Security notes · Required tests.

Model field details are in the [data dictionary](../database/DATA_DICTIONARY.md).

### 3.1 `accounts`

**Purpose:** event-specific identity, credentials, sessions, account lifecycle, profile, administrative permission assignment.

**Main models:** `User`, `UserProfile`, `AdministratorPermission`, `AccountToken` (email verification and password recovery, stored hashed).

**Business rules**

- Email is the login identifier, normalised (trim, lower-case) and unique case-insensitively.
- Passwords are stored only as Argon2id hashes. No password is ever logged or returned.
- Account states: `PENDING_VERIFICATION`, `ACTIVE`, `SUSPENDED`, `DEACTIVATED`. Only `ACTIVE` may authenticate.
- Login is rate limited per IP and per account in the database. Failure responses are uniform for unknown email and wrong password.
- Logout deletes the server-side session. Password change invalidates all other sessions. Suspension invalidates all sessions immediately.
- Administrative rights are `AdministratorPermission` rows: `(user, permission_code, event [nullable = global], granted_by, granted_at, revoked_at)`. Checks read active rows on every request; revocation applies at the next request.
- An administrator cannot grant themselves a permission. The permission code list is a code constant, not free text.

**Services owned:** `register_account`, `verify_email`, `authenticate`, `logout`, `change_password`, `request_password_reset`, `confirm_password_reset`, `suspend_account`, `reactivate_account`, `deactivate_account`, `grant_permission`, `revoke_permission`, `require_mfa`.

**Exposed API:** `/api/v1/auth/*`, `/api/v1/me` (profile part), `/api/v1/admin/permissions*`.

**Depends on:** `audit` (write), nothing else. Identity is the root of the dependency graph.

**Must not control:** registration status, event roles (those come from `registrations`), quotas, scoring.

**Security notes:** Argon2id parameters per OWASP (m=19456, t=2, p=1 minimum). Session cookie flags and CSRF per D-02 ([AUTHENTICATION_DESIGN.md](../security/AUTHENTICATION_DESIGN.md)). MFA is mandatory for every administrator account (D-02, D-10). Sessions are Django server-side sessions; rotation on login and privilege change; invalidation on logout, password change and suspension. Reset tokens are random, hashed at rest, single-use and short-lived.

**Tests:** AU group in [SECURITY_TESTING.md](../security/SECURITY_TESTING.md): login, lockout, uniform failure, session rotation, logout invalidation, password change invalidation, reset single use, suspended account refusal, self-grant refusal.

---

### 3.2 `events`

**Purpose:** the event record, its configuration, schedule, state machine and transition guards.

**Main models:** `Event` (state, times, timezone, configuration fields), `EventStateTransition` (append-only history of transitions) or the same data in `AuditLog` — the append-only transition record is kept in `audit` and the event row holds only the current state.

**Business rules**

- Nine states: `DRAFT`, `SCHEDULED`, `REGISTRATION_OPEN`, `REGISTRATION_CLOSED`, `ACTIVE`, `FROZEN`, `CLOSED`, `RESULTS_PUBLISHED`, `ARCHIVED`.
- Only the transitions in [COMPETITION_LIFECYCLE.md](../product/COMPETITION_LIFECYCLE.md) §2 are allowed. Any other transition raises `StateConflict`.
- Server time is the authority for all deadlines (`registration_opens_at`, `registration_closes_at`, `starts_at`, `ends_at`).
- `accepts_submissions()` is a single domain function: state in `{ACTIVE, FROZEN}` and server time within the competition window. Every write path that needs the check calls it.
- Transitions write an audit entry with previous state, new state, actor and reason.
- Check-in window is configuration on the event, not tied only to `ACTIVE`.

**Services owned:** `create_event`, `configure_event`, `transition_event`, `accepts_submissions`, `accepts_registrations`, `is_challenge_visible_to`, `publish_announcement`, `unpublish_announcement`.

**Exposed API:** `/api/v1/events/*`, `/api/v1/announcements`, `/api/v1/admin/events/*`, `/api/v1/admin/announcements*`.

**Depends on:** `audit`. It exposes pure query functions to other apps rather than importing them.

**Must not control:** who is registered, challenge content, points.

**Security notes:** Configuration changes are audited with before/after values. Visibility flags never reveal hidden events to anonymous users.

**Tests:** state transition guards for every edge; deadline enforcement at the boundary; invalid transition returns 409 with current state; audit entry on transition.

---

### 3.3 `universities`

**Purpose:** university records and per-event allocations, with capacity arithmetic and the atomic reservation primitive.

**Main models:** `University`, `UniversityAllocation` (`event`, `university`, `competitor_limit`, `guest_limit`, `competitor_reserved`, `guest_reserved`).

**Business rules**

- Allocation values are data. Default policy (KIUT 5/unlimited; other universities 5/10) is a template copied into a new event; no literal quota exists in application logic.
- `NULL` limit means unlimited (guests only under the default policy).
- `available = NULL if limit is NULL else limit - reserved`.
- **Reservation primitive:** a single conditional update inside the caller's transaction: increment `reserved` only where `limit IS NULL OR reserved < limit`; the affected row count decides success. `SELECT ... FOR UPDATE` is an equivalent alternative.
- Release decrements the counter and never goes below zero (check constraint `reserved >= 0` and `competitor_reserved <= competitor_limit` where the limit is not null).
- Lowering a limit below the current reserved count is refused unless an explicit forced override with a reason is given; the override is audited and never evicts reservations automatically.
- Deactivating a university with reservations for the event is refused.

**Services owned:** `create_university`, `update_university`, `set_allocation`, `reserve_slot(actor, event, university, audience, tx) -> bool`, `release_slot(event, university, audience)`, `capacity_for(event, university)`, `list_allocations(event)`.

`reserve_slot` and `release_slot` are called by `registrations` inside its transaction; they do not commit on their own.

**Exposed API:** `/api/v1/universities*`, `/api/v1/admin/universities*`, `/api/v1/admin/universities/{id}/allocations`.

**Depends on:** `audit` only. `universities` does not check event state; `registrations` checks the registration window before calling `reserve_slot()`.

**Must not control:** registration records or decisions.

**Security notes:** the public capacity endpoint returns aggregate availability only and is rate limited. Capacity arithmetic is never trusted from the client.

**Tests:** RQ group: concurrent reservation for the last seat gives exactly one success; unlimited guest never blocks; limit reduction below reserved refused; release floor at zero; allocation values editable without code change.

---

### 3.4 `registrations`

**Purpose:** event applications, slot reservation, verification records, approve/reject decisions, ticket issue and venue check-in.

**Main models:** `Registration`, `RegistrationDocument`, `RegistrationVerification`, `Ticket`, `CheckIn`.

**Business rules**

- One registration per `(event, user)`. Competitor fields (D-05 accepted): full name, email, password, university, student ID or registration number, consent. Guest fields: full name, email, password, university, consent. College/faculty, department, year of study, academic programme and phone are not collected. An identity document is requested only when the event specifically requires it. How a person without a university registers is open decision D-16.
- One competitor registration number per `(event, university)`, enforced by a unique constraint on a normalised value.
- On submit: validate fields → call `universities.reserve_slot()` inside the transaction → create the registration in `SLOT_RESERVED` (then `UNDER_REVIEW` when queued). If competitor capacity is full, the service returns a typed outcome so the API can offer guest registration; if guest capacity is also full, it returns the contact message.
- Anonymous submission with an email that already belongs to an account is refused with `EMAIL_ACCOUNT_EXISTS`: the applicant must log in and submit the registration from their session (the body then omits the password). This stops one person attaching an application to another person's account.
- Approve: `registration.decide` permission, not the owner, not already decided; sets `APPROVED`, creates the ticket in the same transaction and queues the notification after commit. Approval **does not** bypass email verification: the account stays `PENDING_VERIFICATION` until the owner verifies the email; an administrator with `participant.manage` may force-activate after an identity check, with an audit entry.
- Reject: mandatory reason; releases the slot atomically with the status change; revokes any ticket; applicant notified.
- Cancel (D-07 accepted): applicant cancellation before approval releases the slot immediately; approved cancellation before the event starts releases the slot and revokes the ticket; cancellation after the event starts revokes the ticket but does not reallocate the slot.
- Expiry (D-07 accepted): the default review window is 72 hours from submission. A scheduled job (`release_stale_reservations`) moves stale `SLOT_RESERVED` and `UNDER_REVIEW` rows to `EXPIRED` and releases the slot atomically. Released slots are available to other eligible applicants; reapplication is allowed while registration remains open, subject to capacity.
- Extension (D-07 accepted): an authorised administrator may extend a review deadline once, bounded to 48 hours, for exceptional verification delays; the reason is recorded and audited.
- Verification (`registration.review`) and approval (`registration.decide`) are separate responsibilities; an administrator cannot approve their own registration.
- Ticket (D-11 accepted): one active ticket per `(event, registration)`; reference is a random 128-bit URL-safe string; optional HMAC signature. Validity is derived from the registration status. Reissue is revoke-first: validate authorisation, revoke the old ticket, create the replacement with `replacement_of_id`, commit atomically; an old QR token is never reactivated. Normal reissue is allowed only for a ticket that has not been checked in. Correction after check-in needs Super Administrator authorisation, mandatory reason, second authorised administrator approval, full audit history, and preserves the original check-in record.
- Check-in: a single conditional update sets `checked_in_at` where it is `NULL`; the affected row count decides success. Every attempt, success or refusal, is recorded.
- Document access is limited to `registration.review`; downloads and deletions are audited. Identity documents are deleted at event end + 14 days unless a dispute is open (D-15).

**Services owned:** `submit_registration`, `cancel_registration`, `release_stale_reservations`, `extend_review_deadline`, `record_verification`, `decide_registration`, `issue_ticket`, `revoke_ticket`, `reissue_ticket`, `correct_checkin`, `validate_ticket`, `check_in_ticket`, `is_approved_competitor(user, event)`, `role_for_event(user, event)`.

**Exposed API:** `/api/v1/registrations*`, `/api/v1/me/registrations`, `/api/v1/me/ticket`, `/api/v1/admin/registrations*`, `/api/v1/admin/tickets*`, `/api/v1/checkin/*`.

**Depends on:** `accounts` (account creation/activation), `events` (state guard), `universities` (reservation), `audit`.

**Must not control:** quota values, event state, challenge content.

**Security notes:** object-level checks by owner or `registration.review`; no applicant enumeration; document files in private storage. Role checks for competitor/guest are answered here (`role_for_event`), so other applications do not query `Registration` directly.

**Tests:** RQ group, registration workflow tests, approval transaction test (status, account, ticket, audit together), rejection releases seat, duplicate decision 409, ticket states, duplicate check-in, ticket for rejected registration, document access by role.

---

### 3.5 `challenges`

**Purpose:** categories, challenge definitions, descriptions, attachments, hints, flag storage and matching, publication and availability.

**Main models:** `ChallengeCategory`, `Challenge`, `ChallengeAttachment`, `ChallengeHint`, `HintUnlock`, `ChallengeFlag`.

**Business rules**

- Publication (`DRAFT`, `PUBLISHED`, `ARCHIVED`) and availability (flag plus optional window) are separate gates. A challenge is open to a competitor only when published, available and the event is `ACTIVE` or `FROZEN`.
- A challenge cannot become available without at least one valid flag configuration (guard in the service).
- Deleting a category with challenges is refused.
- Attachments are static, validated by content type and size, stored privately under a generated key, and delivered only through an authenticated endpoint that re-checks role, registration approval, event state and availability. Eligible competitors only, while the event is `ACTIVE` or `FROZEN`; guests and unauthenticated visitors never receive them. When the event becomes `ARCHIVED`, original attachments are removed from active storage and no publicly accessible copy remains (D-12). Only static challenges are supported in the first release (D-09).
- Flags live in `ChallengeFlag`, separate from `Challenge`, with a matching rule (case sensitivity, whitespace trim, prefix rule). No read serialiser includes a flag for any role. Flag changes are audited without recording the value.
- Hints are free (D-06): eligible competitors may access them; guests are refused; administrators configure and release them with `hint.manage`. An optional per-challenge access limit (`hint_access_limit`) is enforced server-side. No `HINT` ledger entry is created and the hint-cost path is disabled; the data model stays extensible for future paid hints.
- Challenge change history records actor, timestamp, changed fields and previous values for fairness-relevant fields.

**Services owned:** `create_category`, `update_category`, `delete_category`, `create_challenge`, `update_challenge`, `set_availability`, `publish_challenge`, `archive_challenge`, `add_attachment`, `replace_attachment`, `delete_attachment`, `open_attachment(actor, attachment_id)`, `add_hint`, `access_hint(actor, hint_id)`, `set_flag`, `match_flag(challenge_id, submitted_value) -> bool`, `list_for_competitor(actor, event)`, `list_public_metadata(event)`, `detail_for_actor(actor, challenge)`.

`match_flag` is the only function that reads the expected value. It compares in one place and returns a boolean only; the expected value never leaves the domain.

**Exposed API:** `/api/v1/challenges*` (role-selected shape), attachment, hint endpoints; admin challenge, file, flag and hint endpoints.

**Depends on:** `events`, `audit`. The hint-cost path to `scoring` and `leaderboard` is disabled in the first release (D-06). The actor's role is resolved by the caller/API layer, not by importing `registrations`.

**Must not control:** score awards, solve records, submission attempts. It exposes `challenge_is_open(challenge, event)` and `match_flag()` to `submissions`.

**Security notes:** role-selected serialisers chosen before serialisation. Guest payload has no description, hint, attachment or flag field. Unavailable challenge returns 404 to a competitor. Attachment download is never served by a static path.

**Tests:** GI group guest isolation; FA group file access; FV group flag matching rules; publish guard; category delete guard; attachment upload validation; free hint access with per-challenge limit and no ledger entry; attachment removal on archive (D-12).

---

### 3.6 `submissions`

**Purpose:** flag attempts, the validation pipeline, attempt records, duplicate prevention and submission abuse controls.

**Main models:** `Submission` (attempt log).

**Business rules**

- Accepted body is exactly `{ "challenge": "<slug>", "flag": "<string>" }`. Any other field returns `400 UNEXPECTED_FIELD`; the identity comes from the session.
- Pipeline order (all fail-closed): authenticated → account `ACTIVE` → event role `COMPETITOR` with `APPROVED` registration → event accepting submissions → server time within the deadline → challenge available → rate limit passed → not already solved → compare flag → transactional write.
- On a correct new solve, one transaction covers: call `scoring.record_valid_solve()` (which creates the `Solve` row, writes the ledger entry and claims first blood), call `leaderboard.refresh_entry()` and record the submission as `CORRECT`. `submissions` owns the transaction and the projection refresh; `Solve` belongs to `scoring`, so `submissions` never writes it directly.
- If the unique constraint on `Solve` is violated (concurrent duplicate), the loser receives `ALREADY_SOLVED` with no points.
- Invalid attempts are recorded with outcome `INCORRECT` or the applicable refusal outcome. A stored submitted value is hashed or truncated and never stored in plaintext when it was correct.
- Submission response never reveals the expected flag, its length, prefix or closeness.
- Rate limits: per competitor per challenge and per competitor overall, backed by database counters for durable limits, with DRF throttling as a first layer only.

**Services owned:** `submit_flag(actor, challenge_slug, flag_value, request_meta)`, `record_attempt(...)`, `list_own_attempts(actor, event)`, `monitor_attempts(event, filters)` (permission-checked), `has_solve(user, challenge)` (a read selector over `scoring`).

**Exposed API:** `POST /api/v1/submissions`, `GET /api/v1/submissions/{id}`, `/api/v1/me/submissions`, `/api/v1/admin/submissions*`.

**Depends on:** `accounts`, `registrations` (role and approval), `events` (state, deadline), `challenges` (availability, `match_flag`, `scoring_info`), `scoring` (`has_solve`, `record_valid_solve`), `leaderboard` (`refresh_entry` in the same transaction), `audit` (abuse events at threshold).

**Must not control:** scoring rules, challenge flags, event state. It calls `challenges.match_flag()` and `scoring.record_valid_solve()`; it does not read `ChallengeFlag` or write `ScoreLedgerEntry` or `Solve` itself.

**Security notes:** the highest-risk write path. Strict allow-list, identity from session, server clock, typed outcome codes, no secret in errors. See [SUBMISSION_AND_SCORING_FLOW.md](../workflows/SUBMISSION_AND_SCORING_FLOW.md).

**Tests:** FV group (valid, invalid, malformed, extra fields, duplicate, unavailable, closed, guest, unapproved) and SI group (tampered fields, duplicate, concurrent correct submissions, concurrent first blood).

---

### 3.7 `scoring`

**Purpose:** scoring policy, pluggable point calculation, the append-only ledger, first blood, and administrative corrections.

**Main models:** `ScoringRule` (event-level and per-challenge configuration), `Solve`, `ScoreLedgerEntry`, `FirstBlood`, `ScoreAdjustment` (optional convenience record linked 1:1 to an adjustment ledger entry; the ledger remains the authority).

**Business rules**

- Every point movement is a `ScoreLedgerEntry` with `event`, `user`, `challenge` (nullable), `entry_type`, `points_delta`, `cause`, `reason` (mandatory for administrative entries), `actor` (null for system), `previous_entry` (for corrections), `scoring_context`, `created_at`. Append-only: no update or delete path.
- Fixed challenges award the configured value. Dynamic challenges call a scoring strategy (§3.7.1). The strategy is selected by `scoring_mode` on the challenge and configured in `ScoringRule`; `submissions` does not know the formula.
- **First blood:** `claim_first_blood(challenge, solve)` does a conditional insert/update inside the solve transaction; the database unique constraint on `(challenge)` guarantees one winner. A voided first blood is corrected by an audited action that promotes the next solve and keeps history.
- Duplicate protection: `Solve` has a unique `(challenge, user)` constraint. A competitor gets at most one award per challenge, except explicit adjustment entries.
- Administrative correction (D-10 accepted): `scoring.adjust`, mandatory reason, non-zero delta, not on the actor's own score, audit record. A second authorised approval is required for adjustments exceeding 10% of the current leader's score and for any adjustment made after results are published; the requester cannot approve their own request. The previous total is read from the ledger, never from the request.
- A consistency check rebuilds totals from the ledger and compares them with the projection; it runs on demand, before each results publication and after bulk corrections.
- Free hints create no ledger entry (D-06); there is no hint-cost path in the first release.

- `record_valid_solve(actor, challenge_id, event_id, scoring_info, submitted_at) -> SolveResult` is the single entry point used by `submissions` inside the submission transaction. `scoring_info` is a plain `ChallengeScoringInfo` value object (mode, base points, minimum points, strategy key, parameters, solve count before this solve) supplied by the caller from `challenges.scoring_info()`. It creates the `Solve` row (unique `(challenge, user)`), calculates the value, writes the `ScoreLedgerEntry` and calls `claim_first_blood()`. It returns the solve, points awarded, new total and first-blood flag. It **does not** refresh the leaderboard; the caller calls `leaderboard.refresh_entry()` in the same transaction.
- `scoring` does not import `challenges` or `leaderboard`. The database FK to `challenges` is a schema relationship only (see [MODULE_DEPENDENCIES.md](MODULE_DEPENDENCIES.md) M12).

**Services owned:** `record_valid_solve(...)`, `claim_first_blood(challenge_id, solve) -> bool`, `adjust_score(actor, target_user, challenge_or_event, delta, entry_type, reason, second_approver=None)`, `get_total(user, event)`, `get_ledger(user, event)`, `list_first_bloods(event)`, `calculate_challenge_value(scoring_info, solve_count) -> int`, `run_consistency_check(event)`, `set_rule(actor, event, challenge, mode, params)`.

#### 3.7.1 Pluggable scoring strategy

```text
ScoreStrategy.calculate(config: ChallengeScoringInfo, solve_count_before) -> int
# config: base_points, minimum_points, strategy_key, params, solve_count_before
```

- The strategy interface is selected by `ScoringRule.strategy_key`. Only `fixed` and `logarithmic_decay` are enabled in the first release (D-03).
- Parameters are stored as validated JSON on `ScoringRule`: `initial_points`, `minimum_points`, `decay_span` (integer ≥ 1) for `logarithmic_decay`; `initial_points` for `fixed`. Each rule has a `rule_version` stored in the award's `scoring_context`.
- Formula (D-03, authoritative in [ADR-006](../decisions/ADR-006-DYNAMIC-SCORING.md)): with `s = solve_count_before`: `s = 0` → `initial_points`; `s ≥ decay_span` → `minimum_points`; otherwise `initial_points - (initial_points - minimum_points) * ln(1+s) / ln(1+decay_span)`; `awarded_points = max(minimum_points, min(initial_points, round_half_up(value)))` using Decimal precision 28 and half-up integer rounding.
- `calculate_challenge_value()` is the only function that computes points. It returns a non-negative integer clamped to `[minimum_points, initial_points]`.
- When a new solve happens, the value used is computed from the `solve_count_before` read and locked inside the transaction; the value is written into the ledger entry's `points_delta` and frozen `scoring_context` snapshot.
- Existing awards never change: future solves and later scoring-rule changes do not rewrite historical points. Any exceptional retroactive revaluation creates a separate auditable `RULE_REVALUATION` ledger entry; it never edits existing rows.
- The default strategy is `fixed`. See [ADR-005](../decisions/ADR-005-SCORING-ARCHITECTURE.md) and [ADR-006](../decisions/ADR-006-DYNAMIC-SCORING.md).

**Exposed API:** `/api/v1/scoring/challenges/{slug}`, `/api/v1/admin/scoring/*`, `/api/v1/me/score`, `/api/v1/me/solves`.

**Depends on:** `events`, `audit`. It receives challenge ids and a `ChallengeScoringInfo` value object from the caller; it does not import `challenges` or `leaderboard`.

**Must not control:** whether a flag is correct (it receives an already-validated solve), ranking order (that is `leaderboard`), challenge availability, projection refresh (the caller refreshes in the same transaction).

**Security notes:** ledger is append-only; adjustments are permission-checked and audited; no client-supplied points or totals. Flags never enter scoring.

**Tests:** SI group (tamper, duplicate, concurrency, first blood), ledger sum consistency, correction cannot edit history, self-correction refused, strategy unit tests for each formula, configuration validation.

---

### 3.8 `leaderboard`

**Purpose:** rankings, standings projection, public solve activity, frozen standings and published final results.

**Main models:** `LeaderboardEntry` (derived projection), `ResultsSnapshot` (immutable published results), optional `HiddenCompetitor` (or a flag on the projection) for audited visibility changes.

**Business rules**

- The projection is derived from `ScoreLedgerEntry`, `Solve` and `FirstBlood`. If it disagrees with the ledger, the ledger wins and the projection is rebuilt.
- Rank order (D-04 accepted): higher total points; then higher number of solves; then earlier time at which the competitor reached their final total score. Ranking is deterministic and never uses database row order. No other tie-break rule may be added without owner approval. The policy is published before the competition.
- The projection is refreshed inside the scoring transaction or immediately after commit through a retry-safe path. RocksDB-style eventual updates are not acceptable for a live solve without a bounded guarantee; the simplest correct first implementation is a synchronous update in the same transaction.
- Visibility phases follow [COMPETITION_LIFECYCLE.md](../product/COMPETITION_LIFECYCLE.md) §6: hidden before `ACTIVE`, live during `ACTIVE`, frozen during `FROZEN` (standings as of the freeze timestamp), final snapshot from `RESULTS_PUBLISHED` onward.
- The public payload contains only fields approved for public display (D-13): rank, display name, university, score, number of solves, first-blood indicator where relevant, solve order and relative event timing where relevant. Never email, passwords, student/registration numbers, identity documents, IP addresses, session information, audit records, flag guesses or submission contents.
- Public-listing opt-out (D-13 accepted): a competitor who opts out is excluded from the public leaderboard and public solve feed, stays visible to authorised administrators, and continues in internal scoring and records without losing points or standing. Public ranks are consecutive over publicly listed competitors only, with no gaps or placeholders; internal ranks include everyone.
- Scoreboard freeze (D-14 accepted, default OFF): when enabled for an event, the live leaderboard and live solve feed are hidden from competitors and guests; administrators keep the live internal view; submissions are still accepted until actual close and scoring and first blood continue normally; challenge metadata stays visible per normal permissions; results become visible when published. Scoreboard freeze is not the event state `FROZEN`.
- Activity feed: display name, challenge name and category, timestamp, first-blood marker. No description, hint or flag.
- Publishing results: requires passing the ledger consistency check, creates an immutable `ResultsSnapshot`, and keeps earlier snapshots.
- Hiding a competitor administratively is an audited state with a reason; it does not delete ledger entries.

**Services owned:** `recalculate_projection(event)`, `refresh_entry(user, event)`, `get_standings(event, viewer_role, pagination)`, `get_activity(event, viewer_role)`, `get_challenge_matrix(event)`, `publish_results(actor, event)`, `set_scoreboard_freeze(actor, event, enabled, reason)`, `hide_competitor(actor, user, event, reason)`, `restore_competitor(...)`.

**Exposed API:** `/api/v1/leaderboard`, `/api/v1/leaderboard/activity`, `/api/v1/leaderboard/challenges`, `/api/v1/leaderboard/final`, `/api/v1/admin/leaderboard/recalculate`, `/api/v1/admin/results/publish`.

**Depends on:** `scoring` (ledger summary reads), `events` (state, freeze time, scoreboard freeze flag), `registrations` (display name and university per D-13), `accounts` (leaderboard opt-out preference), `audit`.

**Must not control:** scores or solves (read-only over scoring records); it never inserts ledger entries.

**Security notes:** client-supplied ordering, score or rank parameters are rejected. Public payload is field-filtered by viewer role. Cache invalidation on scoring events if a cache is added.

**Tests:** LB tests: projection equals full ledger recomputation; tie-break deterministic for D-04; event-state `FROZEN` hides post-freeze solves as of `frozen_at`; scoreboard freeze hides live public leaderboard and feed but does not block submissions or scoring; snapshot immutable; opted-out competitor absent from public board and feed but kept in ledger with unchanged internal rank and no public rank gaps; guest payload field contract.

---

### 3.9 `administration`

**Purpose:** thin composition layer for workflows that span applications, plus permission wiring and the overview endpoint.

**Main models:** none of its own. It reads models through other applications' selectors/services only.

**Business rules**

- `administration` never re-implements a domain rule. A cross-application workflow (for example "approve batch", "publish results", "reopen event") calls the owning services in one transaction boundary owned by the workflow service.
- Every admin endpoint requires an explicit permission code (or "any active administrator" for the overview, which returns only aggregate operational data).
- The overview shows event state, queue depth, capacity health, submission rate and recent audit entries. It performs no mutation.

**Services owned:** `get_overview(actor, event)`, `run_batch_approval(actor, registration_ids, note)` (delegates to `registrations.decide_registration` per item with per-item audit), `export_standings(actor, event)`.

**Exposed API:** `/api/v1/admin/overview`, `/api/v1/admin/permissions*` (delegates to `accounts`), `/api/v1/admin/audit` (delegates to `audit`).

**Depends on:** all domain apps for read models and delegated services.

**Must not control:** any domain state directly; no model definitions.

**Security notes:** permission checks are explicit; no generic "admin model update" endpoint; no raw record editing.

**Tests:** each endpoint refused without the permission; overview returns no flags, documents or tokens.

---

### 3.10 `audit`

**Purpose:** the append-only activity log and its read API.

**Main models:** `AuditLog` (`actor`, `action_code`, `target_type`, `target_id`, `event`, `before_state`, `after_state`, `reason`, `request_id`, `ip_truncated`, `outcome`, `created_at`).

**Business rules**

- One service, `record(actor, action_code, target, before, after, reason, request_meta)`, called by other applications. The actor may be `None` for system actions.
- Filter recorded data: never passwords, hashes, session ids, tokens, flag values, document contents or unnecessary personal data.
- Append-only: no update or delete path in the application. Database role for the application does not have `DELETE` on this table in production settings (recommended).
- Read requires `audit.read`. Exports are audited.

**Services owned:** `record(actor_id, actor_role, action_code, target, before, after, reason, request_meta, outcome)`, `list_entries(actor, filters, pagination)`, `export_entries(actor, filters)`.

**Exposed API:** `/api/v1/admin/audit`.

**Depends on:** nothing. `record()` takes `actor_id` and `actor_role` as plain values, so `audit` imports no domain application.

**Must not control:** business decisions. It only records them.

**Security notes:** secrets scrubber is applied to `before_state`/`after_state`; audit failure handling follows the rule in §7.

**Tests:** audit entry written for every privileged test action; secrets absent from serialised entries; read refused without `audit.read`; update path does not exist.

---

## 4. Where logic belongs

| Rule | Owning application | Called by |
|---|---|---|
| Quota arithmetic and reservation | `universities` | `registrations` |
| Registration status transitions and decisions | `registrations` | API, batch workflow |
| Role for an event (competitor/guest) | `registrations` | all apps via `role_for_event` |
| Event state and deadline acceptance | `events` | submissions, challenges, registrations, leaderboard, check-in |
| Challenge visibility and flag matching | `challenges` | submissions, API |
| Attempt recording and submission limits | `submissions` | API |
| Point calculation, ledger, first blood | `scoring` | submissions, administrative adjustment workflow |
| Ranking and results snapshot | `leaderboard` | API |
| Ticket validity and check-in | `registrations` | API |
| Permission catalogue and grants | `accounts` | all admin endpoints |
| Audit writing | `audit` | every app |

If a rule appears in two applications, one copy is wrong. Remove it and call the owner.

---

## 5. Dependencies and transactions across modules

| Operation | Transaction owner | Modules touched inside the transaction |
|---|---|---|
| Submit registration | `registrations` | `registrations`, `universities` (reserve), then `accounts` (create pending account) |
| Approve registration | `registrations` | `registrations`, `registrations` ticket issue, `audit`. Account activation is separate: it happens when the owner verifies the email (or an admin force-activates with audit) |
| Submit flag | `submissions` | `submissions`, `scoring` (solve, ledger, first blood), `leaderboard` (projection refresh called by `submissions`), optionally `audit` |
| Adjust score | `administration` adjustment workflow | `scoring` (ledger entry, audit), `leaderboard` (projection refresh called by the workflow), `events` (state check) |
| Hint access (free, D-06) | `challenges.access_hint` | `challenges` only; no ledger entry and no leaderboard refresh |
| Check in ticket | `registrations` | `registrations`, `audit` |
| Publish results | `leaderboard` | `leaderboard`, `events` (state transition delegated), `audit` |

A service called inside another service's transaction must accept the caller's transaction (no nested commit). Use `transaction.atomic()` without an inner commit. Do not start background work inside the transaction; queue it after commit.

---

## 6. Role answers for other apps

Other applications never query `Registration` directly. `registrations` exposes:

- `role_for_event(user, event) -> COMPETITOR | GUEST | None` — `APPROVED` only.
- `is_approved_competitor(user, event) -> bool`.
- `is_approved_attendee(user, event) -> bool`.

The API layer may batch these lookups for list endpoints to avoid N+1 queries.

---

## 7. Audit failure policy

- For a change where audit is part of the fairness record (registration decision, score adjustment, permission grant, state transition, flag change), write the audit entry **inside** the transaction. If the audit write fails, the change fails.
- For high-volume or non-critical events (successful login, failed login, ticket validation failures), write the audit entry after the main change and do not roll back the user action; a failure is logged server-side and alerted.

---

## 8. Django signals policy

| Allowed | Forbidden |
|---|---|
| Decoupling non-critical side effects, such as invalidating a local cache after a model save | Flag validation, quota reservation, first blood, ledger writing, permission checks |
| Test support, if it does not alter behaviour | Any rule that must run inside a specific transaction or be visible to a second caller |
| | Sending email inside a signal on a critical transaction |

If a rule must always run when data changes, put it in the service and make the service the only write path. Do not rely on `post_save` to enforce a business rule.

---

## 9. Background jobs

The first release needs a scheduled job for registration expiry (D-07) and for data-retention deletion (D-15). A Celery worker is optional ([ADR-001](../decisions/ADR-001-BACKEND-ARCHITECTURE.md)); the same tasks can run from a management command scheduled by the operating system. Tasks:

| Task | Trigger | Idempotent | Notes |
|---|---|---|---|
| Send email notification | After commit of a relevant change | Yes (dedupe by event key) | Retry with backoff |
| Release stale reservations (`release_stale_reservations`) | Periodic (for example every few minutes) | Yes (status-guarded update) | Required: expires `SLOT_RESERVED` and `UNDER_REVIEW` at `review_expires_at` (72-hour default) and releases slots atomically (D-07) |
| Data-retention deletion | Daily/periodic | Yes | Deletes identity documents at event end + 14 days unless a dispute is open; submission attempts and check-in records at event end + 90 days; truncates/expires security logs at 30 days; anonymizes registration identity data at event end + 1 year where possible; audits each deletion (D-15) |
| Remove archived attachments | On event transition to `ARCHIVED` (synchronous or queued) | Yes | Removes original challenge attachments from active storage; no public copy remains (D-12) |
| Recalculate leaderboard projection | Periodic consistency check | Yes | Never the only update path |
| Generate results export | Admin request | Yes | Written to private storage |

Tasks call the same service functions as the API. A task must not bypass permission checks silently: system tasks either act with an explicit system principal or call a service variant that is documented as system-only and audited.

---

## 10. Caching

No cache is required initially. If Redis is added:

- Cache only derived data (leaderboard payload, challenge catalogue, capacity summary). PostgreSQL remains the source of truth.
- Keys include the event id and a version or timestamp; invalidation happens on the scoring/transition write path.
- Never cache an authorisation decision or a secret flag.
- Losing the cache must never change the result of a write.

---

## Related documents

- [Backend architecture](BACKEND_ARCHITECTURE.md) — layering, layout, transaction patterns
- [Module dependencies](MODULE_DEPENDENCIES.md)
- [Database architecture](../database/DATABASE_ARCHITECTURE.md)
- [API specification](../api/API_SPECIFICATION.md)
- [ADR-001 Backend architecture](../decisions/ADR-001-BACKEND-ARCHITECTURE.md)
- [Security architecture](../security/SECURITY_ARCHITECTURE.md)
