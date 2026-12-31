# Decision Register — KIUT Cyber CTF

This register records every decision that affects the build. It separates what is approved from what is still open.

**Rule:** an agent recommendation is never an approved decision. A decision is `ACCEPTED` only when the project owner approves it and this file records the date and the owner.

**Status values**

| Status | Meaning |
|---|---|
| `ACCEPTED` | Approved by the project owner. Treat as a requirement. |
| `Open` | Not decided. Do not assume an answer. Build so that the answer can be applied without a rewrite. |
| `Partially decided` | Some sub-questions are approved, others are open. The open parts are listed. |

**How to update this file**

1. Set the status to `ACCEPTED`, add the decision date and the owner's name or role.
2. Copy the result into the affected documents (the register links to them).
3. Remove the open-question row from the affected module documents.
4. Do not delete the option analysis. It explains why the decision was made.
5. Open a new `D-xx` ID for each new question that needs the owner.

**Current state (2026-12-15):** the project owner approved all fifteen recommended decisions **D-01 to D-15**. They are `ACCEPTED` and form the authoritative architecture baseline. One new question, **D-16** (registration of a person without a university), is `Open`.

---

## 1. Confirmed requirements

These are confirmed. They are not open for renegotiation by an agent. They come from the project brief.

| ID | Confirmed requirement | Documented in |
|---|---|---|
| C-01 | Three user categories: Competitor, Guest (spectator), Administrator. Individual competition; no teams. | [USER_ROLES_AND_PERMISSIONS.md](../product/USER_ROLES_AND_PERMISSIONS.md) |
| C-02 | The platform is an independent product with its own codebase, backend, database, identity and data. No dependency on the Digital Club website. | [PRODUCT_OVERVIEW.md](../product/PRODUCT_OVERVIEW.md) |
| C-03 | React + TypeScript frontend; Python + Django + Django REST Framework backend; PostgreSQL; modular monolith. | [SYSTEM_ARCHITECTURE.md](../architecture/SYSTEM_ARCHITECTURE.md) |
| C-04 | The backend is the authoritative source of truth for scores, permissions, flags, eligibility and event state. | [BACKEND_ARCHITECTURE.md](../architecture/BACKEND_ARCHITECTURE.md) |
| C-05 | Default quotas: KIUT 5 competitor slots and unlimited guest slots; each non-KIUT university 5 competitor slots and 10 guest slots. Values are configurable and never hard-coded. | [UNIVERSITY_ALLOCATIONS.md](../modules/UNIVERSITY_ALLOCATIONS.md) |
| C-06 | Registration is event-specific and uses hybrid approval: automatic atomic slot reservation, then manual administrator review. | [REGISTRATION_AND_VERIFICATION.md](../modules/REGISTRATION_AND_VERIFICATION.md) |
| C-07 | Simultaneous registrations must not exceed a university allocation. | [UNIVERSITY_ALLOCATIONS.md](../modules/UNIVERSITY_ALLOCATIONS.md) |
| C-08 | Passwords are hashed with Argon2id. | [AUTHENTICATION.md](../modules/AUTHENTICATION.md) |
| C-09 | Scoring is hybrid: fixed and dynamic challenges. A score ledger is the record of scoring events. | [SCORING_AND_FIRST_BLOOD.md](../modules/SCORING_AND_FIRST_BLOOD.md) |
| C-10 | A competitor cannot score twice for the same challenge; the database enforces this. | [DATABASE_DESIGN.md](../architecture/DATABASE_DESIGN.md) |
| C-11 | First blood is tracked and accurate under concurrent correct submissions. | [SCORING_AND_FIRST_BLOOD.md](../modules/SCORING_AND_FIRST_BLOOD.md) |
| C-12 | Guests must not retrieve challenge descriptions, hints, attachments, flags or submission endpoints. The backend enforces this. | [ACCESS_CONTROL.md](../security/ACCESS_CONTROL.md) |
| C-13 | Challenges include static (files) and live (interactive targets) delivery models. The first release supports static challenges only; live delivery is kept extensible and deferred (D-09). | [CHALLENGE_ENGINE.md](../modules/CHALLENGE_ENGINE.md) |
| C-14 | Approved attendees receive a unique QR ticket. The backend validates tickets; each ticket is checked in at most once. | [TICKETS_AND_CHECK_IN.md](../modules/TICKETS_AND_CHECK_IN.md) |
| C-15 | The API is versioned under `/api/v1/`. | [API_ARCHITECTURE.md](../architecture/API_ARCHITECTURE.md) |
| C-16 | Backend applications: `accounts`, `events`, `universities`, `registrations`, `challenges`, `submissions`, `scoring`, `leaderboard`, `administration`, `audit`. | [BACKEND_ARCHITECTURE.md](../architecture/BACKEND_ARCHITECTURE.md) |
| C-17 | No application code, dependencies, models, migrations or deployments exist in this repository at this stage. | [../README.md](../../README.md) |

---

## 2. Approved decisions (D-01 to D-15)

All fifteen decisions below are **ACCEPTED** by the project owner on 2026-12-15. The full decision statements and consequences are in [OWNER_DECISIONS.md](OWNER_DECISIONS.md) and in the linked ADRs. Detail entries follow the summary.

| ID | Topic | Status | Approved option | ADR / owner document | Related modules |
|---|---|---|---|---|---|
| D-01 | CTF engine | **ACCEPTED** | Custom Django CTF engine in the modular monolith; no CTFd | [ADR-002](../decisions/ADR-002-CTF-ENGINE.md) | all |
| D-02 | Authentication | **ACCEPTED** | Django server-side sessions with CSRF protection; MFA mandatory for every administrator | [ADR-003](../decisions/ADR-003-AUTHENTICATION.md) | `accounts` |
| D-03 | Dynamic scoring | **ACCEPTED** | Hybrid fixed + logarithmic dynamic scoring with frozen awards; `RULE_REVALUATION` for exceptional retroactive change | [ADR-006](../decisions/ADR-006-DYNAMIC-SCORING.md) | `scoring`, `submissions` |
| D-04 | Leaderboard tie-breaking | **ACCEPTED** | Total points → number of solves → earlier time the final total was reached | [LEADERBOARD.md](../modules/LEADERBOARD.md) §2 | `leaderboard` |
| D-05 | Registration fields | **ACCEPTED** | Reduced fields (Option B): name, email, password, university, student ID/registration number (competitor only), consent; no college/faculty, department, year, programme or phone | [REGISTRATION_AND_VERIFICATION.md](../modules/REGISTRATION_AND_VERIFICATION.md) | `registrations`, `accounts` |
| D-06 | Challenge hints | **ACCEPTED** | Free hints with configurable per-challenge access limits; no point deduction in the first release; guests have no access | [CHALLENGE_ENGINE.md](../modules/CHALLENGE_ENGINE.md) §8 | `challenges` |
| D-07 | Registration slot reservation, expiry and cancellation | **ACCEPTED** | 72-hour review window; automatic expiry; release rules; 48-hour audited extension | [REGISTRATION_AND_VERIFICATION.md](../modules/REGISTRATION_AND_VERIFICATION.md), [UNIVERSITY_ALLOCATIONS.md](../modules/UNIVERSITY_ALLOCATIONS.md) | `registrations`, `universities` |
| D-08 | Real-time updates | **ACCEPTED** (updated 2026-12-31) | Original release used API polling; now authenticated SSE for notifications and live challenge activity, HTTP for history/read/preferences/recovery, ASGI single-worker deployment and scheduled command. No Redis yet; see ADR-007 for historical context and multi-worker requirement. | [ADR-007](../decisions/ADR-007-REALTIME-UPDATES.md), [Notifications and SSE](../modules/NOTIFICATIONS_AND_SSE.md) | frontend, notifications, `leaderboard`, `events` |
| D-09 | Live challenge isolation | **ACCEPTED** | Static challenges only for the first event; live targets deferred with isolation requirements | [ADR-009](../decisions/ADR-009-CHALLENGE-ISOLATION.md) | `challenges` |
| D-10 | Administrative roles and permissions | **ACCEPTED** | Permission-code enforcement with eight named role bundles; two-person approval for sensitive score adjustments | [ADR-010](../decisions/ADR-010-ADMIN-PERMISSIONS.md) | `administration`, `accounts`, all admin areas |
| D-11 | Ticket revocation and reissue | **ACCEPTED** | Revoke-first replacement; checked-in ticket correction only by explicit Super Administrator authorization, reason, second approver and full audit | [TICKETS_AND_CHECK_IN.md](../modules/TICKETS_AND_CHECK_IN.md) §11 | `registrations` |
| D-12 | Challenge attachment retention and post-event access | **ACCEPTED** | Eligible competitors only while event is `ACTIVE`/`FROZEN`; removed from active storage at `ARCHIVED`; sanitized exports only | [ADR-008](../decisions/ADR-008-FILE-STORAGE.md) | `challenges`, storage |
| D-13 | Public leaderboard privacy | **ACCEPTED** | Display name and university, with genuine public-listing opt-out; opted-out competitors are hidden without revealing participation | [LEADERBOARD.md](../modules/LEADERBOARD.md) §2, [DATA_PROTECTION.md](../security/DATA_PROTECTION.md) | `leaderboard`, `accounts` |
| D-14 | Scoreboard freeze | **ACCEPTED** | Optional event-level freeze, default OFF; freeze hides live board and live solve feed from competitors and guests; submissions and scoring continue | [COMPETITION_LIFECYCLE.md](../product/COMPETITION_LIFECYCLE.md) §6 | `events`, `leaderboard` |
| D-15 | Data retention | **ACCEPTED** | Short document-retention policy (Option B) with the retention table below | [DATA_PROTECTION.md](../security/DATA_PROTECTION.md) §6 | `registrations`, `audit`, `submissions`, storage |

Architecture decision records for all technical choices are in [docs/decisions/](../decisions/). ADRs linked to D-01 to D-15 are `Accepted`. An ADR never changes a decision status by itself.

### D-01 — CTF engine architecture — ACCEPTED

- **Approved option:** custom Django CTF engine (Option A).
- **Decision statement:** build the CTF functionality directly in the project's Django modular monolith. Events, competitors, guests, administrators, registrations, challenges, attachments, flags, hints, submissions, scoring, leaderboards, tickets, check-in and audit records share one identity model and one authoritative data model. Do not introduce CTFd as a separate engine or external synchronisation dependency. Keep the architecture modular; do not put all business logic in one application.
- **Rationale:** one source of truth, one permission and authorisation model, one transaction can protect solve, score ledger and first blood together, and the project owns its implementation and testing.
- **Consequences:** the team builds and tests the CTF core itself; the ten Django applications keep their boundaries; reference platforms are UX references only.
- **Related:** [ADR-002](../decisions/ADR-002-CTF-ENGINE.md), all modules.

### D-02 — Authentication architecture — ACCEPTED

- **Approved option:** Django server-side sessions with CSRF protection (Option A).
- **Decision statement:** use server-managed sessions, not browser-accessible JWT authentication. Controls: `HttpOnly` session cookies; `Secure` in production; `SameSite=Lax` or stricter where compatible; CSRF protection on every state-changing request; session rotation after login and privilege changes; session invalidation after logout and password change; idle and absolute session expiry; login throttling; generic authentication errors that do not expose account existence; MFA mandatory for every administrator account; prefer same-site frontend and API deployment. Never expose session identifiers or authentication secrets to frontend JavaScript.
- **Consequences:** token-based auth classes are not used for the browser; CSRF handling is a required control; session store is database-backed; admin login requires a second factor.
- **Related:** [ADR-003](../decisions/ADR-003-AUTHENTICATION.md), `accounts`, [AUTHENTICATION_DESIGN.md](../security/AUTHENTICATION_DESIGN.md), [API_SPECIFICATION.md](../api/API_SPECIFICATION.md).

### D-03 — Dynamic scoring — ACCEPTED

- **Approved option:** hybrid fixed and logarithmic dynamic scoring, with frozen awards (Option B).
- **Decision statement:** fixed challenges keep a constant value. Dynamic challenges use a deterministic logarithmic decay between `initial_points` and `minimum_points`, computed from the solve count before the solve. The awarded points and scoring context are stored in an immutable ledger entry. Future solves never change past awards; later rule changes never silently rewrite historical awards. Exceptional retroactive revaluation creates a separate auditable `RULE_REVALUATION` ledger entry.
- **Formula (deterministic, documented):**

  ```text
  solve_count_before = number of valid, non-voided solves for the challenge before this solve
  decay_span         = configured integer >= 1 (solve count at which the value reaches minimum_points)

  value = initial_points                                                         if solve_count_before = 0
  value = initial_points - (initial_points - minimum_points)
          * ln(1 + solve_count_before) / ln(1 + decay_span)                      if 0 < solve_count_before < decay_span
  value = minimum_points                                                         if solve_count_before >= decay_span

  awarded_points = max(minimum_points, min(initial_points, round_half_up(value)))
  ```

  Parameters: `initial_points` (> 0), `minimum_points` (0 ≤ minimum ≤ initial), `decay_span` (integer ≥ 1), `strategy_key = logarithmic_decay`. `ln` is the natural logarithm, evaluated with fixed-precision `Decimal` arithmetic (28 significant digits) and rounded half-up to the nearest integer. The formula is monotone non-increasing. The first solver (`solve_count_before = 0`) receives `initial_points`; from `decay_span` solvers onward the value is `minimum_points`. The previous quadratic formula in ADR-006 was not a logarithmic model and is replaced by this formula.
- **Stored context:** every solve ledger entry stores mode, `initial_points`, `minimum_points`, `decay_span`, `solve_count_before`, computed value and rule identifier/version in `scoring_context`.
- **Concurrency and transactions:** the solve, ledger entry, first blood and leaderboard refresh happen in one transaction; duplicate solve is prevented by the unique constraint on `(challenge_id, user_id)`; an optional challenge row lock is taken by `submissions` through `challenges.lock_for_submission()`.
- **Tests:** unit tests cover `solve_count_before = 0`, `1`, `decay_span - 1`, `decay_span`, `decay_span + 1`, `minimum_points = initial_points`, `decay_span = 1`, rounding boundaries and invalid parameters; the ledger consistency check runs before results publication.
- **Related:** [ADR-006](../decisions/ADR-006-DYNAMIC-SCORING.md), [ADR-005](../decisions/ADR-005-SCORING-ARCHITECTURE.md), [SCORING_AND_FIRST_BLOOD.md](../modules/SCORING_AND_FIRST_BLOOD.md).

### D-04 — Leaderboard tie-breaking — ACCEPTED

- **Approved option:** total points → number of solves → earlier time the competitor reached their final total score (Option B).
- **Decision statement:** ranking order is deterministic and consistent: (1) higher total points; (2) higher number of solves; (3) earlier time at which the competitor reached their final total score (the timestamp of the last scoring event that produced the current total). No additional tie-break rule is introduced without explicit owner approval. The policy is published before the competition.
- **Consequences:** ranking inputs (total, solves, `last_scoring_at`) are stored in the projection and recomputed deterministically; the rule is applied identically in live ranking and in the results snapshot.
- **Related:** [LEADERBOARD.md](../modules/LEADERBOARD.md) §2, [LEADERBOARD_FLOW.md](../workflows/LEADERBOARD_FLOW.md).

### D-05 — Registration information and data minimization — ACCEPTED

- **Approved option:** reduced registration fields (Option B).
- **Decision statement:**
  - Competitor registration collects: full name, email address, password, university, student ID or registration number, and required consent.
  - Guest registration collects: full name, email address, password, university, and required consent.
  - Do not collect by default: college or faculty, department, year of study, academic programme, phone number.
  - Identity documents may be requested only when an event specifically requires them.
- **Consequences:** request validation, data dictionary, models, API examples, privacy documentation and admin verification screens use the reduced list. How a person without a university registers is **not defined** and is tracked as open decision **D-16**.
- **Related:** [REGISTRATION_AND_VERIFICATION.md](../modules/REGISTRATION_AND_VERIFICATION.md) §2–§3, [DATA_DICTIONARY.md](../database/DATA_DICTIONARY.md) §4.1, [API_SPECIFICATION.md](../api/API_SPECIFICATION.md).

### D-06 — Challenge hints — ACCEPTED

- **Approved option:** free hints with configurable access limits (Option A).
- **Decision statement:** in the first release hints do not deduct points; eligible competitors may access hints; guests cannot access hints; administrators can configure and release hints (`hint.manage`); per-challenge hint access limits may be configured; hint access is authorised server-side. The data model may stay extensible for future paid or point-deducted hints, but no such functionality is enabled in the first release.
- **Consequences:** no `HINT` ledger entry is written in the first release; the future hint-cost path stays closed (not enabled). Hint access is recorded per competitor and hint.
- **Related:** [CHALLENGE_ENGINE.md](../modules/CHALLENGE_ENGINE.md) §8, [CHALLENGE_ACCESS_FLOW.md](../workflows/CHALLENGE_ACCESS_FLOW.md).

### D-07 — Registration slot reservation, expiry and cancellation — ACCEPTED

- **Approved option:** 72-hour review window with automatic expiry (Option A).
- **Decision statement:**
  - On submission, capacity is checked and a slot is reserved atomically; the application enters verification/review. An authorised administrator approves or rejects it and the applicant is notified. The default review window is 72 hours.
  - Stale `SLOT_RESERVED` and `UNDER_REVIEW` reservations expire automatically and the slot is released.
  - Applicant cancellation before approval: release the slot immediately. Rejection: release immediately. Expiry: release automatically. Approved cancellation before the event starts: release the slot and revoke its ticket. Cancellation after the event starts: revoke the ticket but do not reallocate the slot.
  - A released slot is available to another eligible applicant. Reapplication is allowed while registration remains open, subject to capacity.
  - Administrator extensions are explicitly authorised, reason-recorded and audited, using a bounded 48-hour extension for exceptional verification delays.
  - Slot allocation and release are atomic; oversubscription under concurrent registration requests is prevented by the conditional update and the constraint backstop.
- **Consequences:** a scheduled expiry job (`release_stale_reservations`) is required; registration states include `EXPIRED`; notifications cover expiry; tests cover concurrency, expiry and release.
- **Related:** [UNIVERSITY_ALLOCATIONS.md](../modules/UNIVERSITY_ALLOCATIONS.md), [REGISTRATION_ARCHITECTURE.md](../workflows/REGISTRATION_ARCHITECTURE.md), [DATA_INTEGRITY_RULES.md](../database/DATA_INTEGRITY_RULES.md).

### D-08 — Real-time updates — ACCEPTED (updated 2026-12-31)

- **Original approved option (2026-12-15):** polling for the first release (Option A) with about 5 s competitor, 10 s guest and 30 s hidden-tab intervals, backoff and caches; no WebSockets initially.
- **Updated implementation decision:** repeated full-history polling and GET-triggered scheduled processing were removed. Private notifications use authenticated SSE through `/api/v1/notifications/stream/` with per-user delivery, session/origin validation, after-commit dispatch, heartbeats, `Last-Event-ID` replay and controlled HTTP count fallback. HTTP remains for history, read actions, preferences and recovery. Scheduled work runs via `process_scheduled_notifications`. Render uses ASGI Uvicorn with one worker; Redis is not introduced because the current deployment has one worker and no Redis service. Multiple workers require a shared broker first.
- **Related:** [ADR-007](../decisions/ADR-007-REALTIME-UPDATES.md), [Notifications and SSE](../modules/NOTIFICATIONS_AND_SSE.md), [LEADERBOARD.md](../modules/LEADERBOARD.md) §5, [FRONTEND_DESIGN.md](../architecture/FRONTEND_DESIGN.md).

### D-09 — Live challenge isolation — ACCEPTED

- **Approved option:** static challenges only for the first event (Option A), with the isolation boundary kept for later live challenges.
- **Decision statement:** the first release supports static challenge resources and downloadable attachments. Do not deploy vulnerable challenge applications, live targets or challenge infrastructure in the first release. Keep the architecture extensible. Future live challenge infrastructure must have: separate hosts or appropriately isolated infrastructure; no access to the main application database; no access to internal services; no shared credentials with the main application; network restrictions; resource and lifetime limits; isolation between targets; validated target URLs and link-out information; a separate threat model and security review.
- **Related:** [ADR-009](../decisions/ADR-009-CHALLENGE-ISOLATION.md), [CHALLENGE_ENGINE.md](../modules/CHALLENGE_ENGINE.md) §9.

### D-10 — Administrative roles and permissions — ACCEPTED

- **Approved option:** permission-code authorisation with eight named role bundles (Option A).
- **Decision statement:** permission codes are the enforcement unit; named roles are bundles of permissions. The eight role bundles are: Super Administrator, Competition Manager, Registration Verifier, Registration Approver, Challenge Manager, Scoring Administrator, Venue Check-in Operator, Auditor. The exact mapping is in [USER_ROLES_AND_PERMISSIONS.md](../product/USER_ROLES_AND_PERMISSIONS.md) §5.2 and [ADR-010](../decisions/ADR-010-ADMIN-PERMISSIONS.md). An administrator may hold multiple bundles. Only Super Administrators (holders of `admin.manage`) may grant or revoke administrative roles or permissions. Verification and approval are separate responsibilities. Administrators must not approve their own registration. MFA is mandatory for every administrator. `audit.read` is restricted to Super Administrator and Auditor. Score adjustments require a reason and an audit record.
- **Sensitive score adjustments:** a second authorised approval is required for adjustments exceeding 10% of the current leader's score, and for any adjustment made after results have been published. The requester cannot approve their own request.
- **Consequences:** admin UI, role seeds and approval workflow use the eight bundles; sensitive permissions (`challenge.flag`, `scoring.adjust`, `admin.manage`) are not granted merely because someone is an administrator.
- **Related:** [ADR-010](../decisions/ADR-010-ADMIN-PERMISSIONS.md), [ADMINISTRATION.md](../modules/ADMINISTRATION.md), [AUTHORIZATION_DESIGN.md](../security/AUTHORIZATION_DESIGN.md), [API_PERMISSIONS.md](../api/API_PERMISSIONS.md).

### D-11 — Ticket revocation and reissue — ACCEPTED

- **Approved option:** revoke-first replacement (Option A), with a stricter rule for checked-in tickets.
- **Decision statement:** normal ticket reissue is permitted only when the original ticket has not been checked in. Normal reissue: validate authorisation (`ticket.manage`), revoke the old ticket, create the replacement ticket, record the relationship using `replacement_of_id`, commit atomically. Never reactivate an old QR token. A ticket that has already been checked in cannot use the normal reissue workflow. A correction after check-in requires explicit Super Administrator authorization, a mandatory reason, a second authorised administrator's approval, full audit history and preservation of the original check-in record.
- **Related:** [TICKETS_AND_CHECK_IN.md](../modules/TICKETS_AND_CHECK_IN.md), [TICKET_AND_CHECKIN_FLOW.md](../workflows/TICKET_AND_CHECKIN_FLOW.md) §6.

### D-12 — Challenge attachment retention and post-event access — ACCEPTED

- **Approved option:** restrict original attachments and remove them after archival (Option A).
- **Decision statement:** original challenge attachments are accessible only to eligible competitors while the event is in `ACTIVE` or `FROZEN` state. Guests and unauthenticated visitors never receive original challenge attachments. When the event reaches `ARCHIVED`, remove original attachments from active storage; ensure backup copies expire according to the documented backup-retention policy; do not leave publicly accessible copies. Public educational material may be released separately only as sanitized exports, excluding flags, secrets, credentials, sensitive challenge infrastructure details, live-target details and other confidential competition information.
- **Related:** [ADR-008](../decisions/ADR-008-FILE-STORAGE.md), [CHALLENGE_ACCESS_FLOW.md](../workflows/CHALLENGE_ACCESS_FLOW.md), [DATA_PROTECTION.md](../security/DATA_PROTECTION.md).

### D-13 — Public leaderboard privacy — ACCEPTED

- **Approved option:** display name and university with genuine public-listing opt-out.
- **Decision statement:** public leaderboard identity consists of rank, display name, university, score, number of solves, first-blood indicator where relevant, and solve order and relative event timing where relevant. The display name defaults to the competitor's full name but can be changed. University is displayed. Competitors may opt out of public leaderboard listing entirely: an opted-out competitor is excluded from the public leaderboard, remains visible to authorised administrators, continues to count in internal scoring and competition records, and does not lose points or competition standing. Public ranks are assigned over publicly listed competitors only (consecutive ranks, no gaps or placeholders), so public display never reveals the identity or participation of an opted-out competitor; internal standings still include everyone. Guests and unauthenticated visitors receive only permitted public leaderboard information. Never expose emails, passwords, student/registration numbers, identity documents, IP addresses, session information, audit records, or flag guesses or submission contents.
- **Related:** [LEADERBOARD.md](../modules/LEADERBOARD.md) §2, [LEADERBOARD_FLOW.md](../workflows/LEADERBOARD_FLOW.md), [API_SPECIFICATION.md](../api/API_SPECIFICATION.md).

### D-14 — Scoreboard freeze — ACCEPTED

- **Approved option:** optional event-level scoreboard freeze, default OFF (Option A).
- **Decision statement:** administrators may enable scoreboard freeze for an event. When enabled: hide the live leaderboard from competitors and guests; hide the live solve feed from competitors and guests; administrators retain access to the live internal view; submissions continue to be accepted until the actual competition close; scoring and first-blood calculations continue normally; challenge metadata remains visible according to normal permissions; results become visible when administrators publish them. A freeze must not stop scoring or silently reject valid submissions.
- **Related:** [COMPETITION_LIFECYCLE.md](../product/COMPETITION_LIFECYCLE.md) §6, [LEADERBOARD_FLOW.md](../workflows/LEADERBOARD_FLOW.md), [LEADERBOARD.md](../modules/LEADERBOARD.md).

### D-15 — Data retention — ACCEPTED

- **Approved option:** short document-retention policy (Option B).
- **Decision statement (baseline retention periods):**

| Data category | Retention |
|---|---|
| Uploaded identity documents | 14 days after the event, unless a dispute is open |
| Registration identity data | Event end + 1 year, then anonymize where possible |
| Submission attempts | Event end + 90 days |
| Check-in records | Event end + 90 days |
| Audit logs | Event end + 1 year minimum |
| Truncated IP/security logs | 30 days |
| Competition results and score ledger | Retain as official records; anonymize personal identifiers when no longer needed |

- **Requirements:** restrict identity-document access; audit document access and deletion; never put document contents in application logs; define how open disputes suspend relevant deletion; ensure backup copies expire under a documented backup-retention cycle; when restoring backups, reapply outstanding deletion requirements; publish retention periods in the privacy notice before registration opens.
- **Legal status:** this policy is **not** legally validated. Tanzanian privacy and data-protection obligations must be reviewed before collecting personal data or launching the platform.
- **Related:** [DATA_PROTECTION.md](../security/DATA_PROTECTION.md), [DATA_INTEGRITY_RULES.md](../database/DATA_INTEGRITY_RULES.md), [ADMINISTRATION.md](../modules/ADMINISTRATION.md).

---

## 3. Open decisions

| ID | Topic | Status | Why it is open | Related document |
|---|---|---|---|---|
| D-16 | Registration without a university | Open | D-05 says applicants select a university, but the documentation does not define how a person without a university registers (audience, allocation or verification path). Do not invent a policy. | [REGISTRATION_AND_VERIFICATION.md](../modules/REGISTRATION_AND_VERIFICATION.md) §2.2 |

### D-16 — Registration of a person without a university

**Status:** Open
**Question:** How does a person who is not a student or member of a participating university register — as a guest only, as a competitor under an "external" or "individual" category, or not at all? Which allocation (if any) applies, and what identity verification is required?

**Context:** D-05 requires a university field for competitor and guest registration, and the allocation model is per university. No document defines the "no university" case. The field list stays as approved in D-05 until the owner decides.

**Options (for the owner):**

| Option | Description |
|---|---|
| A. Not allowed | Registration requires selecting a participating university; no other route. |
| B. Guest only | A person without a university may register as a guest under an explicit "external" category with its own guest limit. |
| C. Competitor under an external allocation | A separate "external/individual" allocation with configurable limits, same verification as other competitors. |

**What must be confirmed:** the option, the allocation or quota value if any, the verification requirement, and whether the university field becomes optional for that path.

---

## 4. Technical proposals and accepted technical designs

The following technical designs are developer-level choices, not product decisions. The ones marked `Accepted` are approved by the owner through the linked ADR; the rest can be adopted by implementers unless the owner objects.

| Topic | Design | Status | Where |
|---|---|---|---|
| Backend architecture | Modular monolith, ten Django applications, service/selector rules | Accepted | [ADR-001](../decisions/ADR-001-BACKEND-ARCHITECTURE.md) |
| Database design | PostgreSQL, append-only ledger, conditional updates, logical schema | Accepted | [ADR-004](../decisions/ADR-004-DATABASE-DESIGN.md) |
| Scoring architecture | Pluggable strategies, append-only ledger, first blood via partial unique index | Accepted | [ADR-005](../decisions/ADR-005-SCORING-ARCHITECTURE.md) |
| File storage | Private storage adapter, authenticated delivery, generated keys | Accepted (boundary) | [ADR-008](../decisions/ADR-008-FILE-STORAGE.md) |
| Redis | Optional cache and temporary state; not required for the first release | Proposal | [SYSTEM_ARCHITECTURE.md](../architecture/SYSTEM_ARCHITECTURE.md) |
| Celery | Optional background tasks (email, expiry jobs); not required until a need exists | Proposal | [SYSTEM_ARCHITECTURE.md](../architecture/SYSTEM_ARCHITECTURE.md) |
| Ticketing | Tickets belong in `registrations`; validity derives from registration status | Proposal | [TICKETS_AND_CHECK_IN.md](../modules/TICKETS_AND_CHECK_IN.md) |
| Leaderboard | Rebuildable projection over the score ledger; the ledger wins | Proposal | [LEADERBOARD.md](../modules/LEADERBOARD.md) |
| Slot reservation | Conditional `UPDATE ... WHERE reserved < limit` or `SELECT FOR UPDATE`; never read-then-write | Proposal | [UNIVERSITY_ALLOCATIONS.md](../modules/UNIVERSITY_ALLOCATIONS.md) |
| First blood | Conditional claim inside the solve transaction plus a partial unique index | Proposal | [SCORING_AND_FIRST_BLOOD.md](../modules/SCORING_AND_FIRST_BLOOD.md) |
| Competition states | The nine states in [COMPETITION_LIFECYCLE.md](../product/COMPETITION_LIFECYCLE.md) | Confirmed design | [docs/README.md](../README.md) consistency checklist |
| Registration states | The eight states in [REGISTRATION_AND_VERIFICATION.md](../modules/REGISTRATION_AND_VERIFICATION.md) §6 | Confirmed design | [docs/README.md](../README.md) consistency checklist |
| Ticket states | Stored: `ISSUED`, `VALID`, `CHECKED_IN`, `REVOKED`; `INVALID` is a validation result only | Confirmed design | [TICKETS_AND_CHECK_IN.md](../modules/TICKETS_AND_CHECK_IN.md) §2 |
