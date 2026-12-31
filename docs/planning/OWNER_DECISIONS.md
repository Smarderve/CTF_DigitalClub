# Project Owner Decisions — KIUT Cyber CTF

Record of the decisions that need the project owner. On **2026-12-15** the project owner approved **D-01 to D-15** as recommended. They are now **ACCEPTED** and are the authoritative project baseline. This file preserves the decision statements, rationale and consequences; the status table is in [DECISION_REGISTER.md](DECISION_REGISTER.md).

**Companion documents:** [DECISION_REGISTER.md](DECISION_REGISTER.md) (status and detail for D-01 to D-16) · [ARCHITECTURE_BASELINE.md](../architecture/ARCHITECTURE_BASELINE.md) (approved baseline) · [IMPLEMENTATION_READINESS.md](IMPLEMENTATION_READINESS.md) (what remains before implementation) · [ARCHITECTURE_RISK_ASSESSMENT.md](ARCHITECTURE_RISK_ASSESSMENT.md)

**One decision is still open:** **D-16** — registration of a person without a university.

---

## 1. Decision status summary

| ID | Topic | Status | Date approved | Decided by |
|---|---|---|---|---|
| D-01 | CTF engine | **ACCEPTED** | 2026-12-15 | Project owner |
| D-02 | Authentication architecture | **ACCEPTED** | 2026-12-15 | Project owner |
| D-03 | Dynamic scoring | **ACCEPTED** | 2026-12-15 | Project owner |
| D-04 | Leaderboard tie-breaking | **ACCEPTED** | 2026-12-15 | Project owner |
| D-05 | Registration information and data minimization | **ACCEPTED** | 2026-12-15 | Project owner |
| D-06 | Challenge hints | **ACCEPTED** | 2026-12-15 | Project owner |
| D-07 | Registration slot reservation, expiry and cancellation | **ACCEPTED** | 2026-12-15 | Project owner |
| D-08 | Real-time updates | **ACCEPTED** | 2026-12-15 | Project owner |
| D-09 | Live challenge isolation | **ACCEPTED** | 2026-12-15 | Project owner |
| D-10 | Administrative roles and permissions | **ACCEPTED** | 2026-12-15 | Project owner |
| D-11 | Ticket revocation and reissue | **ACCEPTED** | 2026-12-15 | Project owner |
| D-12 | Challenge attachment retention and post-event access | **ACCEPTED** | 2026-12-15 | Project owner |
| D-13 | Public leaderboard privacy | **ACCEPTED** | 2026-12-15 | Project owner |
| D-14 | Scoreboard freeze | **ACCEPTED** | 2026-12-15 | Project owner |
| D-15 | Data retention | **ACCEPTED** | 2026-12-15 | Project owner |
| D-16 | Registration without a university | Open | — | — |

Detailed statements and consequences: [DECISION_REGISTER.md](DECISION_REGISTER.md) §2 and §3. The ADRs for D-01/02/03/07/09/10 are `Accepted` in [docs/decisions/](../decisions/).

---

## 2. How to answer D-16

Record the choice in the table below, then update [DECISION_REGISTER.md](DECISION_REGISTER.md): set the status to `ACCEPTED`, add the date and owner, and copy the result into the affected documents ([REGISTRATION_AND_VERIFICATION.md](../modules/REGISTRATION_AND_VERIFICATION.md), [UNIVERSITY_ALLOCATIONS.md](../modules/UNIVERSITY_ALLOCATIONS.md), [API_SPECIFICATION.md](../api/API_SPECIFICATION.md), [DATA_DICTIONARY.md](../database/DATA_DICTIONARY.md)).

| Decision | Approved option | Owner | Date | Notes |
|---|---|---|---|---|
| D-16 | | | | |

Questions already answered in the project documentation (three user categories, individual competition, React/Django/PostgreSQL, Argon2id, five competitor and guest quotas, hybrid approval, backend as source of truth, `/api/v1/`, ledger-based scoring) are **not** repeated here.

---

## 3. Accepted decisions — statements, rationale and consequences

### D-01 — CTF engine architecture — ACCEPTED

**Approved:** custom Django CTF engine.

Build the CTF functionality directly into the project's Django modular monolith. Events, competitors, guests, administrators, registrations, challenges, challenge attachments, flags, hints, submissions, scoring, leaderboards, tickets, check-in and audit records share one identity model and one authoritative data model. Do not introduce CTFd as a separate engine or external synchronisation dependency. Keep the architecture modular; custom implementation does not mean one application holds all business logic.

**Rationale:** one authoritative source of truth; one permission and authorisation model; database transactions protect solve, score ledger and first-blood operations together; the project owns implementation and testing. Candidate options (CTFd integration, CTFd-only) were rejected because they need a second identity and score authority and a fragile integration bridge. Full analysis: [ADR-002](../decisions/ADR-002-CTF-ENGINE.md).

**Consequences:** the project builds and tests the CTF core; the ten Django applications and their dependency rules apply; reference platforms remain UX references only.

### D-02 — Authentication architecture — ACCEPTED

**Approved:** Django server-side sessions with CSRF protection.

Use server-managed sessions, not browser-accessible JWT authentication. Requirements:

- `HttpOnly` session cookies; `Secure` in production.
- `SameSite=Lax`, or stricter where compatible with the application.
- CSRF protection on every state-changing request.
- Session rotation after login and privilege changes.
- Session invalidation after logout and password changes.
- Idle and absolute session expiry.
- Login throttling.
- Generic authentication errors that do not expose account existence.
- MFA mandatory for every administrator account.
- Prefer same-site frontend and API deployment.
- Do not expose session identifiers or authentication secrets to frontend JavaScript.

**Rationale:** the session stays on the server, so logout and revocation are immediate; JavaScript cannot read the credential; Django's session and CSRF controls are mature. Full analysis: [ADR-003](../decisions/ADR-003-AUTHENTICATION.md).

**Consequences:** the frontend API client sends credentials with the session cookie and a CSRF token on unsafe methods; the session store is database-backed; admin MFA is a release requirement.

### D-03 — Dynamic scoring — ACCEPTED

**Approved:** hybrid fixed and logarithmic dynamic scoring, with frozen awards.

- Fixed-value challenges keep a constant value.
- Dynamic challenges use logarithmic decay with `initial_points` and `minimum_points`.
- The value for a new solver is calculated from the solve count before that solve using the deterministic formula in [ADR-006](../decisions/ADR-006-DYNAMIC-SCORING.md) and [SCORING_AND_FIRST_BLOOD.md](../modules/SCORING_AND_FIRST_BLOOD.md) §3.
- The awarded points and scoring context are stored in an immutable ledger entry.
- Future solves do not change points already awarded.
- Later scoring-rule changes do not silently rewrite historical awards.
- Exceptional retroactive revaluation creates a separate, auditable `RULE_REVALUATION` ledger entry.

**Rationale:** rewards early solves, stays bounded, every award is final at solve time, and the ledger history is reproducible and auditable.

**Consequences:** one formula and its parameters (`initial_points`, `minimum_points`, `decay_span`) are documented and published before the competition; unit tests cover boundaries; score-ledger integrity checks run before publication.

### D-04 — Leaderboard tie-breaking — ACCEPTED

Ranking order:

1. Higher total points.
2. Higher number of solves.
3. Earlier time at which the competitor reached their final total score.

**Rationale:** deterministic, uses stored data (total, solve count, last scoring time), and rewards breadth before speed.

**Consequences:** the ordering is used in scoring/leaderboard documentation, API responses, results publication and tests. It is published before the competition. No additional tie-break rule is added without owner approval.

### D-05 — Registration information and data minimization — ACCEPTED

**Approved:** reduced registration fields (Option B).

- Competitor: full name, email address, password, university, student ID or registration number, required consent.
- Guest: full name, email address, password, university, required consent.
- Not collected by default: college or faculty, department, year of study, academic programme, phone number.
- Identity documents only when an event specifically requires them.

**Consequences:** registration specifications, data dictionary, models, API examples, validation, privacy documentation and admin verification use the reduced list. The case of a person without a university is tracked as open decision **D-16** (see §7).

### D-06 — Challenge hints — ACCEPTED

**Approved:** free hints with configurable access limits.

In the first release: hints do not deduct points; eligible competitors may access hints; guests cannot access hints; administrators configure and release hints; per-challenge hint access limits may be configured; hint access is authorised server-side. The data model may stay extensible for future paid or point-deducted hints, but that functionality is not enabled in the first release.

**Consequences:** no hint ledger entry is written in the first release; the hint-cost path in `challenges` is designed but disabled; hints are not returned to guests or unauthenticated visitors.

### D-07 — Registration slot reservation, expiry and cancellation — ACCEPTED

**Approved:** 72-hour review window with automatic expiry.

- Submission checks capacity, reserves a slot atomically and enters review.
- An authorised administrator approves or rejects; the applicant is notified.
- Default review window: 72 hours. Stale `SLOT_RESERVED` and `UNDER_REVIEW` reservations expire automatically.
- Release: cancellation before approval releases immediately; rejection releases immediately; expiry releases automatically; approved cancellation before the event starts releases the slot and revokes the ticket; cancellation after the event starts revokes the ticket but does not reallocate the slot.
- A released slot is available to another eligible applicant. Reapplication is allowed while registration remains open, subject to capacity.
- Administrator extensions are explicitly authorised, reason-recorded and audited; a bounded 48-hour extension applies for exceptional verification delays.
- Slot allocation and release are atomic; oversubscription under concurrent requests is prevented.

**Consequences:** the scheduled expiry job, state transitions, constraints, notifications and tests are part of the registration module.

### D-08 — Real-time updates — ACCEPTED (updated 2026-12-31)

**Original approved option (2026-12-15):** polling for the first release with about 5 s competitor, 10 s guest and 30 s hidden-tab defaults, backoff, caches and no new messaging infrastructure.

**Updated implementation (2026-12-31):** the notification provider no longer polls `GET /notifications/` every 5 seconds, and notification GET views no longer run scheduled processing. One authenticated SSE subscription per application session delivers all private notification categories and live challenge activity; HTTP still provides history, unread count, read actions, preferences and recovery. Reconnect uses `Last-Event-ID` replay with exponential backoff; if SSE is unavailable, controlled count-based HTTP fallback triggers history refresh only when the count changes. Scheduled notifications run through `process_scheduled_notifications`. Render runs Uvicorn on `config.asgi:application` with one worker. Redis is not added now because there is only one worker and no Redis service; multi-worker deployment requires a shared broker first. See [ADR-007](../decisions/ADR-007-REALTIME-UPDATES.md) and [Notifications and SSE](../modules/NOTIFICATIONS_AND_SSE.md).

**Historical rationale:** polling originally avoided new messaging infrastructure and kept operations simple; the update removes repeated full-history requests and HTTP-triggered side effects while retaining the database as the authoritative record.

### D-09 — Live challenge isolation — ACCEPTED

**Approved:** static challenges only for the first event.

The first release supports static challenge resources and downloadable attachments. No vulnerable challenge applications, live targets or challenge infrastructure are deployed in the first release. The architecture stays extensible. Future live challenge infrastructure must have: separate hosts or isolated infrastructure; no access to the main application database; no access to internal services; no shared credentials with the main application; network restrictions; resource and lifetime limits; isolation between targets; validated target URLs and link-out information; a separate threat model and security review.

**Consequences:** the `LIVE` delivery model is not enabled in the first release; LC security tests apply only when live targets exist. Boundary: [ADR-009](../decisions/ADR-009-CHALLENGE-ISOLATION.md).

### D-10 — Administrative roles and permissions — ACCEPTED

**Approved:** permission-code authorisation with eight named role bundles.

Permission codes are the enforcement unit; roles are bundles. Bundles: Super Administrator, Competition Manager, Registration Verifier, Registration Approver, Challenge Manager, Scoring Administrator, Venue Check-in Operator, Auditor. The exact code mapping is in [USER_ROLES_AND_PERMISSIONS.md](../product/USER_ROLES_AND_PERMISSIONS.md) §5.2 and [ADR-010](../decisions/ADR-010-ADMIN-PERMISSIONS.md).

- An administrator may hold multiple role bundles.
- Only Super Administrators (holders of `admin.manage`) may grant or revoke administrative roles or permissions.
- Verification and approval are separate responsibilities.
- Administrators must not approve their own registration.
- MFA is mandatory for every administrator.
- `audit.read` is restricted to Super Administrator and Auditor.
- Score adjustments require a reason and an audit record.
- A second authorised approval is required for adjustments exceeding 10% of the current leader's score, and for any adjustment after results have been published. The requester cannot approve their own request.
- Sensitive permissions are not granted merely because a user is an administrator.

**Consequences:** admin UI, role seeds, API permission classes and approval workflows implement the permission codes and bundles; tests cover separation of duties and the second-approval threshold.

### D-11 — Ticket revocation and reissue — ACCEPTED

**Approved:** revoke-first replacement.

Normal reissue is permitted only when the original ticket has not been checked in. Steps: validate authorisation; revoke the old ticket; create the replacement; record the relationship using `replacement_of_id`; commit atomically. Never reactivate an old QR token. A checked-in ticket cannot use the normal reissue workflow. A correction after check-in requires explicit Super Administrator authorization, a mandatory reason, a second authorised administrator's approval, full audit history and preservation of the original check-in record.

### D-12 — Challenge attachment retention and post-event access — ACCEPTED

**Approved:** restrict original attachments and remove them after archival.

Original attachments are accessible only to eligible competitors while the event is `ACTIVE` or `FROZEN`. Guests and unauthenticated visitors never receive original attachments. At `ARCHIVED`: remove original attachments from active storage; backup copies expire under the documented backup-retention policy; no publicly accessible copies remain. Sanitized public educational exports may be released separately and must exclude flags, secrets, credentials, sensitive challenge infrastructure details, live-target details and other confidential competition information.

### D-13 — Public leaderboard privacy — ACCEPTED

**Approved:** display name and university with genuine public-listing opt-out.

Public leaderboard identity: rank, display name, university, score, number of solves, first-blood indicator where relevant, solve order and relative event timing where relevant. Display name defaults to the competitor's full name but can be changed. University is displayed. A competitor may opt out of public leaderboard listing entirely: excluded from the public leaderboard; visible to authorised administrators; continues to count in internal scoring and competition records; does not lose points or standing. Public ranks are assigned over publicly listed competitors only, so no gap or placeholder reveals an opted-out competitor; internal standings include everyone. Never expose email addresses, passwords, student/registration numbers, identity documents, IP addresses, session information, audit records, or flag guesses or submission contents.

### D-14 — Scoreboard freeze — ACCEPTED

**Approved:** optional event-level scoreboard freeze, default OFF.

When enabled: hide the live leaderboard and live solve feed from competitors and guests; administrators keep the live internal view; submissions continue to be accepted until the actual close; scoring and first-blood calculations continue normally; challenge metadata stays visible per normal permissions; results become visible when administrators publish them. A freeze must not stop scoring or silently reject valid submissions.

**Consequences:** `FROZEN` is distinct from `ARCHIVED`; submissions are accepted in `FROZEN`; visibility filtering applies to leaderboard and solve feed endpoints for non-administrators.

### D-15 — Data retention — ACCEPTED

**Approved:** short document-retention policy (Option B).

| Data category | Retention |
|---|---|
| Uploaded identity documents | 14 days after the event, unless a dispute is open |
| Registration identity data | Event end + 1 year, then anonymize where possible |
| Submission attempts | Event end + 90 days |
| Check-in records | Event end + 90 days |
| Audit logs | Event end + 1 year minimum |
| Truncated IP/security logs | 30 days |
| Competition results and score ledger | Retain as official records; anonymize personal identifiers when no longer needed |

Additional requirements: restrict identity-document access; audit document access and deletion; never put document contents in application logs; open disputes suspend the relevant deletion; backup copies expire under a documented backup-retention cycle; after restoring backups, reapply outstanding deletion requirements; publish retention periods in the privacy notice before registration opens.

**Legal note:** the policy has **not** been legally validated. Tanzanian privacy and data-protection obligations must be reviewed before collecting personal data or launching the platform.

---

## 4. Operational confirmations (no product decision needed)

These are not product questions, but the owner should name a responsible person or confirm the rule before the event:

| Item | Why it matters | Proposed default |
|---|---|---|
| Database backup and restore | A tested restore is the only protection against losing the result (AR-16, `DATA_PROTECTION.md` §7). | PITR for the live event; pre-event and post-event logical exports; encrypted backups; one restore test before the first event; a named owner. |
| Recovery after a database restore | A restore can resurrect revoked tickets or consumed check-ins (INT-78). | The recovery procedure states how attendance is re-verified at the desk; restored tickets are re-checked against the check-in register; outstanding retention deletions are re-applied. |
| Email sender/provider | Verification and notifications depend on SMTP; an event-day outage must not block admission (AR-24). | Use a reliable transactional sender; keep the admin force-activate path; manual identity verification at the desk does not depend on email. |
| Admin accounts | Over-privileged or shared admin accounts remove accountability (AR-21). | Separate account per administrator; MFA for every administrator (D-02, D-10); no shared login. |
| Venue check-in fallback | Check-in depends on the venue device/network. | A printed attendance list or offline list of approved registrations as the documented fallback; the scan result is authoritative once imported. |
| Backup-retention cycle | D-15 requires backup copies of deleted data to expire under a documented cycle. | State the backup-retention period in the privacy notice and in the operations runbook; re-apply outstanding deletions after any restore. |

---

## 5. Optional capabilities not in the first release

These are deliberately **not** decisions required now. They are recorded so nobody assumes them silently:

- **Paid or point-deducted hints:** data model may support it; not enabled in the first release (D-06).
- **Live challenges:** static only for the first event; live targets need a separate design, threat model and security review (D-09).
- **WebSockets / SSE:** authenticated SSE delivers private notifications and live challenge activity (D-08 updated 2026-12-31); HTTP remains for notification history/read actions/recovery and leaderboard pages retain documented HTTP polling. WebSockets are not required.
- **Public archive / write-ups:** only as sanitized exports excluding flags, secrets, credentials, infrastructure details and other confidential information (D-12).
- **Team competitions, multiple simultaneous live events, automated judging of non-flag tasks:** outside the current requirements.
- **MFA for competitor accounts:** administrators only; competitor MFA is optional later.
- **Registration CAPTCHA / bot protection:** not required; email verification, rate limiting and manual review are the current controls.

---

## 6. Decisions the owner does not need to make

These were resolved at developer level in the Task 03 review; they do not change product behaviour:

| Item | Resolved as |
|---|---|
| Dependency cycles F-01 to F-03 | Removed: `scoring` has no `leaderboard`/`challenges` imports; `audit` is a leaf; callers refresh the leaderboard projection. |
| Challenge row lock ownership F-04 | Optional lock via `challenges.lock_for_submission()`, taken by `submissions`; correctness rests on the partial unique index. |
| `universities → events` edge F-05 | Removed; `registrations` checks event state. |
| Approval versus email verification F-06 | Canonical rule: approval does not bypass email verification; audited force-activate is the exception. |
| Anonymous registration with an existing email F-07 | `409 EMAIL_ACCOUNT_EXISTS`; log in and submit from the session. |
| Ticket `INVALID` state F-08 | Validation result only; stored tickets use the four lifecycle states. |
| Reissue ordering F-09 | Revoke old ticket before inserting the replacement, same transaction. |
| ER/diagram first-blood annotation F-10 | Partial unique index where `voided_at IS NULL`. |
| Duplicate `/me/ticket` API row F-11 | Removed; endpoint defined once. |
| Hint-cost caller path F-13 | Closed list of ledger-mutating callers; caller refreshes the projection. Hint cost is disabled in the first release (D-06). |
| Idempotency of flag submissions | Natural key `(challenge_id, user_id)` plus attempt log; no extra idempotency key. |
| Import-linter and service-layer tests | Planned implementation controls (see [IMPLEMENTATION_READINESS.md](IMPLEMENTATION_READINESS.md)). |

---

## 7. Open matter

### D-16 — Registration of a person without a university

**Status:** Open. See [DECISION_REGISTER.md](DECISION_REGISTER.md) §3.

D-05 requires a university for competitor and guest registration and the allocation model is per university. The documentation does not define how a person without a university registers. Until the owner decides, keep the D-05 fields and do not invent an external or university-less registration path.

---

## 8. What remains before implementation

The fifteen accepted decisions no longer block work. What remains:

1. **D-16** (registration without a university) — only blocks the registration form and allocation path for that case.
2. **Engineering prerequisites** owned by the build: test runner, CI, import linter, contract check, PostgreSQL test setup, security test pass, backup/restore test.
3. **External prerequisites:** Tanzanian privacy and data-protection legal review before collecting personal data or launching; hosting/provider choices; licence.
4. **Operations confirmations** in §4.

See [IMPLEMENTATION_READINESS.md](IMPLEMENTATION_READINESS.md) for the area-by-area status.
