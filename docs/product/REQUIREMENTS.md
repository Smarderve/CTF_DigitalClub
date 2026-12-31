# Requirements — KIUT Cyber CTF

Numbered requirements. Each has an ID used by other documents. Use these IDs in tests and commits (`Implements FR-SCORE-04`).

**Legend:** **R** = requirement (confirmed or accepted decision D-01 to D-15, accepted 2026-12-15) · **D-xx** = open decision (currently only D-16). Decisions D-01 to D-15 are accepted; the decision register records the statements.

---

## 1. Functional requirements

### 1.1 Identity and authentication (`AUTH`)

| ID | Requirement | Kind |
|---|---|---|
| FR-AUTH-01 | Competitors and guests register with accounts owned by the CTF platform. No dependency on Digital Club accounts. | R |
| FR-AUTH-02 | Passwords are hashed with Argon2id at OWASP-recommended minimum parameters. No password is ever stored, logged or returned in recoverable form. | R |
| FR-AUTH-03 | Login supports email and password, with rate limiting and lockout or progressive delay after repeated failures. | R |
| FR-AUTH-04 | The system supports account recovery through a time-limited, single-use, unguessable token delivered to the registered email. | R |
| FR-AUTH-05 | MFA is mandatory for every administrator account (D-02, D-10); the factor type is an implementation choice. | R |
| FR-AUTH-06 | Sessions expire (idle and absolute). Logout invalidates the current session on the server. Changing a password invalidates other sessions. Session rotation occurs on login and privilege change. | R |
| FR-AUTH-07 | Accounts move through explicit lifecycle states: `PENDING_VERIFICATION`, `ACTIVE`, `SUSPENDED`, `DEACTIVATED`. Only `ACTIVE` accounts may authenticate. | R |
| FR-AUTH-08 | Authentication uses Django server-side sessions with `HttpOnly`, `Secure` (`SameSite=Lax` or stricter) cookies and CSRF protection on every state-changing request. No JWT is used in the browser (D-02 accepted). | R |

### 1.2 Registration (`REG`)

| ID | Requirement | Kind |
|---|---|---|
| FR-REG-01 | Registration is event-specific. A user registers for a specific event. | R |
| FR-REG-02 | Competitor registration and guest registration are separate flows with separate requirements. | R |
| FR-REG-03 | Competitor registration collects: full name, email address, password, university, student ID or registration number, and required consent. Guest registration collects: full name, email address, password, university, and required consent. College or faculty, department, year of study, academic programme and phone number are not collected by default (D-05 accepted). | R |
| FR-REG-04 | An identity document is requested and accepted only when the event configuration specifically requires it (D-05). | R |
| FR-REG-05 | On submission the system checks university capacity, reserves a slot atomically when capacity exists, and moves the registration into review. | R |
| FR-REG-06 | Approval is hybrid: automatic slot reservation followed by manual administrator review and an explicit approve or reject decision. | R |
| FR-REG-07 | The applicant is informed of the outcome, and of the reason for a rejection when one is given. | R |
| FR-REG-08 | A competitor registration for a full university may be redirected to guest registration when guest capacity exists. | R |
| FR-REG-09 | When no relevant capacity exists the applicant receives an explicit message and the contact route for KIUT Digital Club. Silent rejection is not permitted. | R |
| FR-REG-10 | Default review window is 72 hours; stale `SLOT_RESERVED` and `UNDER_REVIEW` reservations expire automatically and release the slot. Cancellation before approval or rejection releases the slot immediately; approved cancellation before the event starts releases the slot and revokes the ticket; cancellation after the event starts revokes the ticket without reallocating the slot. Reapplication is allowed while registration remains open, subject to capacity. Administrator extensions are explicitly authorised, reason-recorded, audited and bounded to 48 hours (D-07 accepted). | R |

### 1.3 Universities and quotas (`ALLOC`)

| ID | Requirement | Kind |
|---|---|---|
| FR-ALLOC-01 | The system stores university records with separate competitor and guest allocations. | R |
| FR-ALLOC-02 | Default policy: KIUT 5 competitor slots and unlimited guest slots; each non-KIUT university 5 competitor slots and 10 guest slots. | R |
| FR-ALLOC-03 | Allocations are administrator-editable data. No allocation value is hard-coded in application logic. | R |
| FR-ALLOC-04 | The system tracks occupied and remaining slots per university and per audience (competitor, guest). | R |
| FR-ALLOC-05 | Capacity is checked and reserved in a single atomic operation so concurrent registrations cannot exceed the allocation. | R |
| FR-ALLOC-06 | An allocation change that would reduce capacity below the number of occupied slots must be rejected or explicitly forced with an audit record. | R |
| FR-ALLOC-07 | Guest capacity may be unlimited (`null` limit). Unlimited capacity must still respect abuse controls. | R |

### 1.4 Competition lifecycle (`EVENT`)

| ID | Requirement | Kind |
|---|---|---|
| FR-EVENT-01 | Competitions have explicit states and defined transitions (see [COMPETITION_LIFECYCLE.md](COMPETITION_LIFECYCLE.md)). | R |
| FR-EVENT-02 | The backend rejects operations that are not valid for the current state, regardless of what the client sends. | R |
| FR-EVENT-03 | Start and end times are enforced on the server. A countdown in the frontend is a display feature, not a control. | R |
| FR-EVENT-04 | After the competition closes, no new flag submission is accepted. | R |
| FR-EVENT-05 | Scoreboard freeze is optional per event and default OFF (D-14 accepted). When enabled, the live leaderboard and live solve feed are hidden from competitors and guests; administrators keep the live view; submissions and scoring continue normally; challenge metadata stays visible per normal permissions; results become visible when administrators publish them. A freeze never stops scoring or rejects valid submissions. | R |
| FR-EVENT-06 | State transitions that affect competitors are recorded in the audit log with the acting administrator. | R |

### 1.5 Challenges (`CHAL`)

| ID | Requirement | Kind |
|---|---|---|
| FR-CHAL-01 | Administrators can create, rename, edit and remove challenge categories. Removal rules must protect challenges that reference them. | R |
| FR-CHAL-02 | A challenge has: name, description, category, difficulty, point value, attachments, hints, flag configuration, availability and publication status. | R |
| FR-CHAL-03 | Publication and availability are separate: a published challenge may be not yet available. Competitors cannot open a challenge that is not available. | R |
| FR-CHAL-04 | The platform supports static challenges (files and resources) and live challenges (interactive targets) as separate delivery models. | R |
| FR-CHAL-05 | Only approved competitors may retrieve challenge descriptions, hints and attachments. Guests receive public metadata only. | R |
| FR-CHAL-06 | Attachments are served through an authenticated endpoint or time-limited signed link. Direct public paths are not permitted for competitor files. | R |
| FR-CHAL-07 | Challenge creation and modification history is recorded. | R |
| FR-CHAL-08 | The first release supports static challenges only. Live challenge provisioning, targets and challenge infrastructure are not deployed in the first release; the model remains extensible and future live infrastructure must meet the isolation requirements of ADR-009 (D-09 accepted). | R |

### 1.6 Submissions (`SUB`)

| ID | Requirement | Kind |
|---|---|---|
| FR-SUB-01 | Only the authenticated competitor may submit a flag, and only for themselves. The client cannot choose the submitting user. | R |
| FR-SUB-02 | The backend verifies, in order: authentication, account state, registration approval, competition accepting submissions, challenge availability, then the flag itself. | R |
| FR-SUB-03 | Flag comparison happens on the server. Flags are never included in any API response to any client. | R |
| FR-SUB-04 | Every attempt is recorded with outcome, timestamp and challenge, for competitor history and abuse analysis. Submission attempts are retained until event end + 90 days (D-15). | R |
| FR-SUB-05 | A competitor cannot receive points more than once for the same challenge. A database uniqueness constraint enforces this. | R |
| FR-SUB-06 | Submission endpoints are rate limited per competitor and per challenge. | R |
| FR-SUB-07 | The backend ignores or rejects client-supplied `points`, `score`, `rank`, `user_id`, `solved`, `first_blood` and similar fields. | R |
| FR-SUB-08 | Responses do not reveal whether a flag is close, nor the expected length or prefix beyond what the challenge explicitly publishes. | R |

### 1.7 Scoring (`SCORE`)

| ID | Requirement | Kind |
|---|---|---|
| FR-SCORE-01 | The platform supports fixed-value challenges: the value set by the administrator applies throughout. | R |
| FR-SCORE-02 | The platform supports dynamic-value challenges whose value depends on solve activity and configured rules. | R |
| FR-SCORE-03 | Dynamic challenges use deterministic logarithmic decay between `initial_points` and `minimum_points` from the solve count before the solve, with the formula and parameters in ADR-006; awarded points and scoring context are frozen in the ledger; future solves do not change past awards; exceptional retroactive change creates a separate audited `RULE_REVALUATION` entry (D-03 accepted). | R |
| FR-SCORE-04 | Every point award creates an immutable ledger entry: competitor, challenge, points, cause, timestamp, scoring context. | R |
| FR-SCORE-05 | Administrative score adjustments record the administrator, the reason, the previous value, the correction and the timestamp. Historical entries are never overwritten or deleted. | R |
| FR-SCORE-06 | The first valid solve of each challenge is recorded as first blood, accurately under concurrent correct submissions. | R |
| FR-SCORE-07 | Ranking order: (1) higher total points, (2) higher number of solves, (3) earlier time the competitor reached their final total score. No additional tie-break without owner approval; published before the competition (D-04 accepted). | R |
| FR-SCORE-08 | The backend computes every score. The frontend only displays it. | R |

### 1.8 Leaderboard (`LB`)

| ID | Requirement | Kind |
|---|---|---|
| FR-LB-01 | The leaderboard shows rank, competitor display name, score and solved challenge count. | R |
| FR-LB-02 | Rankings derive only from server-side data. Client-supplied scores or ranks are ignored. | R |
| FR-LB-03 | Competitors and guests can view the leaderboard according to public visibility rules. | R |
| FR-LB-04 | Challenge solve activity and first-blood information are available where public display is enabled. | R |
| FR-LB-05 | Final results can be published as an authoritative, frozen snapshot. | R |
| FR-LB-06 | Private notifications and live challenge announcements use authenticated SSE with per-user delivery, reconnect/replay and controlled HTTP fallback; HTTP remains for notification history/read actions/recovery. Leaderboard HTTP endpoints remain transport-independent and may use the documented polling defaults (D-08 updated 2026-12-31). | R |
| FR-LB-07 | Public leaderboard identity is rank, display name (defaults to full name, changeable), university, score, solve count, first-blood indicator and solve order/relative timing where relevant. Competitors may opt out of public leaderboard listing entirely; opted-out competitors are excluded from the public board but count in internal scoring, and public ranks over listed competitors only never reveal their participation. Email, passwords, student/registration numbers, documents, IP addresses, session information, audit records and submission contents are never public (D-13 accepted). | R |

### 1.9 Hints (`HINT`)

| ID | Requirement | Kind |
|---|---|---|
| FR-HINT-01 | A challenge may have zero or more hints. A hint may be hidden until unlocked. | R |
| FR-HINT-02 | Hints are free in the first release (no point deduction). Per-challenge hint access limits are configurable; administrators configure and release hints; guests cannot access hints; access is authorised server-side. The data model stays extensible for future paid hints, but that functionality is not enabled (D-06 accepted). | R |

### 1.10 Tickets and check-in (`TICKET`)

| ID | Requirement | Kind |
|---|---|---|
| FR-TICKET-01 | Every approved attendee (competitor or guest) is eligible for one ticket per event. | R |
| FR-TICKET-02 | A ticket has a unique, unguessable identifier rendered as a QR code. The QR payload must not encode personal data, and must not be forgeable as an identity claim. | R |
| FR-TICKET-03 | Only the backend validates a ticket. Check-in is performed by an authorised operator. | R |
| FR-TICKET-04 | A ticket can be checked in once. A second check-in attempt is refused and clearly reported. | R |
| FR-TICKET-05 | Check-in records the timestamp, the operator and the event. | R |
| FR-TICKET-06 | The system distinguishes valid, already used, invalid, revoked, and not-approved tickets. | R |
| FR-TICKET-07 | Normal reissue is revoke-first: validate authorisation (`ticket.manage`), revoke the old ticket, create the replacement with `replacement_of_id`, commit atomically; never reactivate an old QR token. Normal reissue is allowed only if the ticket has not been checked in. Correction after check-in requires explicit Super Administrator authorization, mandatory reason, a second authorised administrator's approval, full audit history and preservation of the original check-in record (D-11 accepted). | R |

### 1.11 Administration (`ADMIN`)

| ID | Requirement | Kind |
|---|---|---|
| FR-ADMIN-01 | The administrative system covers the 22 modules listed in [ADMINISTRATION.md](../modules/ADMINISTRATION.md). | R |
| FR-ADMIN-02 | Administrative rights are separated. No single role is assumed to hold every permission. | R |
| FR-ADMIN-03 | Every privileged action is authorised on the server and recorded in the audit log. | R |
| FR-ADMIN-04 | Administrative score corrections follow a defined workflow that preserves the ledger. | R |
| FR-ADMIN-05 | Authorisation uses 20 permission codes with eight role bundles (Super Administrator, Competition Manager, Registration Verifier, Registration Approver, Challenge Manager, Scoring Administrator, Venue Check-in Operator, Auditor). An administrator may hold multiple bundles; only Super Administrators grant or revoke roles or permissions; verification and approval are separate; no self-approval; `audit.read` is restricted to Super Administrator and Auditor; a second approval is required for adjustments over 10% of the current leader's score and for any adjustment after publication (D-10 accepted). | R |

### 1.12 Announcements (`ANN`)

| ID | Requirement | Kind |
|---|---|---|
| FR-ANN-01 | Administrators can publish, edit and unpublish announcements for the event. | R |
| FR-ANN-02 | Announcements are visible to competitors and guests, and may be visible to unauthenticated visitors if the event is public. | R |

## 2. Non-functional requirements

### 2.1 Security (`SR`)

| ID | Requirement |
|---|---|
| SR-01 | The backend is the sole authority for every security-relevant decision. |
| SR-02 | Authorisation is enforced server-side at both function level and object level. |
| SR-03 | Passwords use Argon2id; authentication uses Django server-side sessions with `HttpOnly`, `Secure`, `SameSite=Lax` (or stricter) cookies; CSRF protection applies to every state-changing request; session rotation on login and privilege change; idle and absolute expiry; login throttling; generic errors; MFA mandatory for every administrator. |
| SR-04 | Rate limits apply to authentication, registration, submission, ticket validation and enumeration-prone endpoints. DRF throttling is a first layer, not the complete defence. |
| SR-05 | CORS is restricted to the known frontend origin(s). |
| SR-06 | Uploads are validated by type, size and content, stored outside the web root, and served only through controlled endpoints. |
| SR-07 | Administrative actions are rate-limited and audited; MFA is mandatory for every administrator account. |
| SR-08 | Error responses do not disclose stack traces, internal identifiers, flags or personal data. |
| SR-09 | Security-sensitive behaviour has automated tests (see [SECURITY_TESTING.md](../security/SECURITY_TESTING.md)). |

### 2.2 Integrity and reliability (`IR`)

| ID | Requirement |
|---|---|
| IR-01 | Flag validation, solve creation, ledger entry and first-blood assignment occur in one database transaction. |
| IR-02 | Database constraints enforce uniqueness for solves, tickets and slot reservations. |
| IR-03 | Slot reservation is safe under concurrency (row locking or an equivalent atomic mechanism). |
| IR-04 | Score history is append-only and recoverable. |
| IR-05 | Backup and restore of competition data is planned before the event (see [DATA_PROTECTION.md](../security/DATA_PROTECTION.md)). |

### 2.3 Performance and usability (`PR`)

| ID | Requirement |
|---|---|
| PR-01 | The leaderboard responds within 1 second under competition load. |
| PR-02 | Flag submission returns a result within 2 seconds under normal load. |
| PR-03 | The interface is usable on a laptop and a phone; the competitor and guest views are responsive. |
| PR-04 | Every list view has defined loading, empty and error states. |
| PR-05 | Competition operations remain correct when the frontend is bypassed entirely. |

### 2.4 Maintainability (`MR`)

| ID | Requirement |
|---|---|
| MR-01 | The backend is a modular monolith with the module boundaries in [BACKEND_ARCHITECTURE.md](../architecture/BACKEND_ARCHITECTURE.md). |
| MR-02 | Business rules exist in one place per rule. |
| MR-03 | The API is versioned under `/api/v1/`. |
| MR-04 | The documentation is updated in the same change as the behaviour it describes. |

## 3. Traceability

| Area | Primary document |
|---|---|
| AUTH | [modules/AUTHENTICATION.md](../modules/AUTHENTICATION.md) |
| REG, ALLOC | [modules/REGISTRATION_AND_VERIFICATION.md](../modules/REGISTRATION_AND_VERIFICATION.md), [modules/UNIVERSITY_ALLOCATIONS.md](../modules/UNIVERSITY_ALLOCATIONS.md) |
| EVENT | [COMPETITION_LIFECYCLE.md](COMPETITION_LIFECYCLE.md) |
| CHAL, HINT | [modules/CHALLENGE_ENGINE.md](../modules/CHALLENGE_ENGINE.md) |
| SUB | [modules/SUBMISSION_AND_FLAG_VALIDATION.md](../modules/SUBMISSION_AND_FLAG_VALIDATION.md) |
| SCORE | [modules/SCORING_AND_FIRST_BLOOD.md](../modules/SCORING_AND_FIRST_BLOOD.md) |
| LB | [modules/LEADERBOARD.md](../modules/LEADERBOARD.md) |
| TICKET | [modules/TICKETS_AND_CHECK_IN.md](../modules/TICKETS_AND_CHECK_IN.md) |
| ADMIN, ANN | [modules/ADMINISTRATION.md](../modules/ADMINISTRATION.md) |
| SR, IR | [security/SECURITY_ARCHITECTURE.md](../security/SECURITY_ARCHITECTURE.md) |
