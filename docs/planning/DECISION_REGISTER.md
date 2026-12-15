# Decision Register — KIUT Cyber CTF

This register records every decision that affects the build. It separates what is confirmed from what is still open.

**Rule:** an agent recommendation is never a confirmed decision. A decision is `Confirmed` only when the project owner confirms it and this file records the date and the owner.

**Status values**

| Status | Meaning |
|---|---|
| `Confirmed` | Approved by the project owner. Treat as a requirement. |
| `Open` | Not decided. Do not assume an answer. Build so that the answer can be applied without a rewrite. |
| `Partially decided` | Some sub-questions are confirmed, others are open. The open parts are listed. |

**How to update this file**

1. Set the status to `Confirmed`, add the decision date and the owner's name or role.
2. Copy the result into the affected documents (the register links to them).
3. Remove the open-question row from the affected module documents.
4. Do not delete the option analysis. It explains why the decision was made.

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
| C-13 | Challenges include static (files) and live (interactive targets) delivery models. | [CHALLENGE_ENGINE.md](../modules/CHALLENGE_ENGINE.md) |
| C-14 | Approved attendees receive a unique QR ticket. The backend validates tickets; each ticket is checked in at most once. | [TICKETS_AND_CHECK_IN.md](../modules/TICKETS_AND_CHECK_IN.md) |
| C-15 | The API is versioned under `/api/v1/`. | [API_ARCHITECTURE.md](../architecture/API_ARCHITECTURE.md) |
| C-16 | Proposed backend applications: `accounts`, `events`, `universities`, `registrations`, `challenges`, `submissions`, `scoring`, `leaderboard`, `administration`, `audit`. | [BACKEND_ARCHITECTURE.md](../architecture/BACKEND_ARCHITECTURE.md) |
| C-17 | No application code, dependencies, models, migrations or deployments exist in this repository at this stage. | [../README.md](../../README.md) |

---

## 2. Open decisions

Summary first, then the detail for each.

| ID | Topic | Status | Recommended option (not approved) | ADR |
|---|---|---|---|---|
| D-01 | Custom Django CTF engine versus Django with CTFd | Open | Custom Django applications in this repository | [ADR-002](../decisions/ADR-002-CTF-ENGINE.md) |
| D-02 | Session-cookie versus token authentication | Open | Session cookie (`HttpOnly`, `Secure`, `SameSite`) with CSRF protection | [ADR-003](../decisions/ADR-003-AUTHENTICATION.md) |
| D-03 | Dynamic scoring formula and parameters | Open | CTFd-style logarithmic decay with freeze at solve time; parameters published | [ADR-006](../decisions/ADR-006-DYNAMIC-SCORING.md) |
| D-04 | Tie-breaking rules | Open | Earlier time of reaching the final score | [LEADERBOARD.md](../modules/LEADERBOARD.md) §2 |
| D-05 | Registration fields and identity verification | Open | The minimal list in §2.5 | [DATA_DICTIONARY.md](../database/DATA_DICTIONARY.md) §4.1 |
| D-06 | Hint cost and limits | Open | Free hints, optional per-hint point cost modelled in data | [CHALLENGE_ENGINE.md](../modules/CHALLENGE_ENGINE.md) §8 |
| D-07 | Cancellation, slot release and expiry | Open | Release on cancellation; 72-hour review window | [UNIVERSITY_ALLOCATIONS.md](../modules/UNIVERSITY_ALLOCATIONS.md) |
| D-08 | Real-time transport | Open | Polling first; SSE if load justifies it | [ADR-007](../decisions/ADR-007-REALTIME-UPDATES.md) |
| D-09 | Live challenge deployment and isolation | Open | Isolated per-challenge network on separate hosts | [ADR-009](../decisions/ADR-009-CHALLENGE-ISOLATION.md) |
| D-10 | Administrator roles and boundaries | Open | Permission grants with named role bundles (canonical proposal: eight roles) | [ADR-010](../decisions/ADR-010-ADMIN-PERMISSIONS.md) |
| D-11 | Ticket revocation and replacement | Open | Revoke by `ticket.manage`; reissue creates a new ticket | [TICKETS_AND_CHECK_IN.md](../modules/TICKETS_AND_CHECK_IN.md) |
| D-12 | Attachment retention and post-event access | Open | Keep while event is not archived; remove on archive | [ADR-008](../decisions/ADR-008-FILE-STORAGE.md) |
| D-13 | Privacy and public leaderboard display | Open | Display name plus university; opt-out allowed | [LEADERBOARD.md](../modules/LEADERBOARD.md) |
| D-14 | Scoreboard freeze usage | Open | Optional freeze window; default: not used unless the event configures one | [OWNER_DECISIONS.md](OWNER_DECISIONS.md) |
| D-15 | Data retention periods | Open | The proposed periods in DATA_PROTECTION.md §6 | [OWNER_DECISIONS.md](OWNER_DECISIONS.md) |

Architecture decision records for all technical choices are in [docs/decisions/](../decisions/). ADRs with status `Pending approval` correspond to open `D-xx` entries above; an ADR recommendation never changes a decision status by itself.

Each entry below has the same shape: what must be confirmed, the options, trade-offs, the recommendation and its limits.

---

### D-01 — Custom Django CTF engine versus Django integrated with CTFd

**Status:** Open
**What must be confirmed by the project owner:** whether the platform is built as its own Django application or wraps or integrates CTFd.

**Options**

| Option | Description |
|---|---|
| A. Custom Django engine | Build the competition features (events, challenges, submissions, scoring, leaderboard, tickets) in the Django apps listed in [BACKEND_ARCHITECTURE.md](../architecture/BACKEND_ARCHITECTURE.md). |
| B. CTFd integration | Use CTFd for the core CTF features and add registration, quotas, tickets and guest views around it. |
| C. Hybrid | Custom Django for registration, verification, tickets and administration; CTFd (or its plugin API) for challenge delivery and scoring. |

**Advantages and disadvantages**

- **A** gives full control over the data model, permissions, audit trail, unified registration and ticket flows. It has one codebase and one identity system. The cost is that the competition logic (flag validation, dynamic scoring, first blood, freeze) is built and tested here.
- **B** reuses mature CTF features. The cost is a second identity and permission model, a tight coupling to CTFd's schema and upgrade path, and duplicated competition state (registration, tickets and announcements sit outside CTFd). CTFd's plugin API also constrains custom admin permissions.
- **C** limits build effort in scoring and challenge delivery but keeps the integration and upgrade risk of B.

**Recommendation (not approved):** Option A. The brief already requires custom registration, university quotas, guest isolation, QR tickets and audit in one coherent system, and lists the Django applications. A single authoritative backend is simpler to secure than a bridge between two systems. The reference products (CTFd, Hack The Box, TryHackMe, CTFzone) are studied for functionality, not copied.

**Confirm:** choose A, B or C. If B or C, decide the CTFd version, the integration boundary and who owns CTFd's database.

---

### D-02 — Session-cookie versus token authentication

**Status:** Open
**What must be confirmed by the project owner:** the authentication transport for the React client and the Django API. The current preference is session cookies, but this is not confirmed.

**Options**

| Option | Description |
|---|---|
| A. Session cookie | Django session; cookie is `HttpOnly`, `Secure`, `SameSite=Lax` (or `strict` where feasible); CSRF token required on state-changing requests. |
| B. Token | DRF token or signed token (for example JWT) stored by the client and sent in the `Authorization` header. |
| C. Session cookie for the browser, token for machine clients | Cookie flow for the web app; a separate mechanism for any future non-browser client. |

**Advantages and disadvantages**

- **A** keeps the credential out of JavaScript, so an XSS bug cannot read it. Django provides session invalidation, password-change invalidation and CSRF protection built in. It needs correct CSRF handling from the React client and a clear same-origin or cross-origin deployment decision.
- **B** avoids CSRF but requires deliberate protection of the token in the client (where to store it, how to refresh it, how to revoke it). A token stored in `localStorage` is readable by any XSS. Token revocation needs server-side state or short lifetimes.
- **C** covers both cases but adds a second code path to secure and test.

**Recommendation (not approved):** Option A for the browser application. It matches the stated preference, reduces client-side secret exposure and uses Django's tested session and CSRF controls. Details are in [AUTHENTICATION.md](../modules/AUTHENTICATION.md).

**Confirm:** choose the scheme. If A, confirm the frontend and API origin relationship (same site or separate origins) because it sets `SameSite`, `Secure` and CORS policies. If B, decide token lifetime, refresh and revocation before code is written.

---

### D-03 — Dynamic scoring formula and parameters

**Status:** Open
**What must be confirmed by the project owner:** the formula, its parameters (minimum value, initial value, decay rate) and whether values are recalculated retroactively as the solver count grows.

**Options**

| Option | Shape | Behaviour |
|---|---|---|
| A. CTFd-style logarithmic decay | `value = max(minimum, ((minimum - initial) / (decay²)) * (solves - 1)² + initial)` | Starts at `initial`, decays as solves grow, clamps at `minimum`. Stable and familiar. |
| B. Linear decay | `value = max(minimum, initial - step × solves)` | Simple to explain. Predictable, less smooth at the floor. |
| C. Inverse-square / proportional | `value ∝ initial / (1 + k × solves)` | Smooth curve; harder to explain to competitors and to tune. |
| D. Step tiers | Value drops by fixed amounts at set solve counts | Very easy to explain. Coarse and easy to game. |

**Cross-cutting question:** when a new solve lowers a dynamic challenge's value, are earlier solvers' awards adjusted (retroactive) or fixed at the value when they solved? The ledger design in [SCORING_AND_FIRST_BLOOD.md](../modules/SCORING_AND_FIRST_BLOOD.md) supports both. Retroactive recalculation changes published scores and needs explicit rules for the freeze window and final results.

**Recommendation (not approved):** Option A (CTFd-style logarithmic decay) with freeze-at-solve-time, detailed in [ADR-006](../decisions/ADR-006-DYNAMIC-SCORING.md). Whichever option is chosen, the formula must be: deterministic for a given solve count, computed on the server only, recorded in each ledger entry's context, and covered by SI-10 in [SECURITY_TESTING.md](../security/SECURITY_TESTING.md).

**Confirm:** the option, the parameter values per challenge (or sensible defaults and min/max bounds), and the retroactive question.

---

### D-04 — Tie-breaking rules

**Status:** Open
**What must be confirmed by the project owner:** the ordered rules that decide ranks when two competitors have the same score.

**Options**

- **A.** Earlier time of reaching the final score wins (the timestamp of the solve that produced the latest score change).
- **B.** Fewer submissions (valid plus invalid) wins.
- **C.** Earlier first-blood, or more first-bloods, wins.
- **D.** Shared rank (equal scores share the same rank, next rank skipped).

**Recommendation (not approved):** A, with D as fallback if the owner prefers not to penalise later solvers. Tie-break inputs must be stored or recomputable from the ledger. The leaderboard projection must apply the same rule every time it is rebuilt.

**Confirm:** the ordered rule list and the treatment of equal scores in the final results.

---

### D-05 — Registration fields and identity verification requirements

**Status:** Open
**What must be confirmed by the project owner:** the exact required and optional fields for competitors and for guests, and what proof of identity or student status is required.

**Current baseline (confirmed):** full name, email, university; for competitors a university registration number and student/college identification details; an uploaded document when the event configuration requires one.

**Options**

- **A. Minimal:** name, email, university, registration number (competitor only). No document upload. Administrators verify against the university register offline.
- **B. Standard:** baseline plus programme or year of study, phone number, and an uploaded student ID document for competitors.
- **C. Strict:** B plus mandatory document check before approval and a verification reference stored per registration.

**Recommendation (not approved):** A for the first event; collect only what the review actually uses. Option B is supported by the data model (the `RegistrationVerification` record and private document storage in [DATA_PROTECTION.md](../security/DATA_PROTECTION.md)) if the owner requires documents.

**Confirm:** each field, whether it is required or optional, the allowed document types and size limit, the retention period for uploaded documents, and whether guests provide any identity fields beyond name, email and university. This must be confirmed before the form and API contract are built.

---

### D-06 — Hint cost and limits

**Status:** Open
**What must be confirmed by the project owner:** whether hints are free, limited per competitor, or cost points, and whether unlocks are reversible.

**Options**

| Option | Behaviour |
|---|---|
| A. Free | Hints unlock at no cost; optional limit per competitor per challenge. |
| B. Point cost | Unlock deducts points, recorded as a negative ledger entry. Unlocks are permanent. |
| C. Manual | Competitor requests an unlock; an administrator grants it. |
| D. Time or admin release | Hints become visible automatically after a set time or on admin release. |

**Recommendation (not approved):** A for the first event; the schema supports B and C without a rewrite. If B is chosen, the deduction must be a ledger entry with a clear reason and must not allow a negative total below zero without owner confirmation.

**Confirm:** the mode, the limit if any, the deduction amount and when it applies.

---

### D-07 — Cancellation, slot release and expiry

**Status:** Open
**What must be confirmed by the project owner:** who can cancel, when a reserved slot is released, and when an unverified or stale registration expires.

**Questions to answer**

1. Can a competitor cancel before approval, after approval, or both?
2. Does a cancelled or rejected registration release its slot immediately, or at the next review cycle?
3. After how long does a `SLOT_RESERVED` / `UNDER_REVIEW` registration expire if no decision is made? The proposed default is 72 hours; this is not confirmed.
4. Can an applicant re-apply after rejection or expiry in the same event?
5. Can an administrator cancel an application and force a release?

**Recommendation (not approved):** release on cancellation and rejection; expire `SLOT_RESERVED`/`UNDER_REVIEW` after a configurable window (proposed default 72 hours); one registration per user per event, with a new registration allowed after `REJECTED` or `EXPIRED` only if the owner allows it. The release operation must be atomic with the state change so the slot is trusted. See [REGISTRATION_AND_VERIFICATION.md](../modules/REGISTRATION_AND_VERIFICATION.md).

**Confirm:** the five questions, and whether the expiry window is per event or global.

---

### D-08 — Real-time updates for leaderboard and activity

**Status:** Open
**What must be confirmed by the project owner:** the transport, and whether "real-time" within seconds is acceptable or near-instant updates are required.

**Options**

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| A. Polling | Client polls the leaderboard and activity endpoints every N seconds. | Simplest; works with any proxy; no long-lived connections. | Server load rises with users; updates lag by N seconds; needs cache-friendly endpoints. |
| B. Server-Sent Events | Server pushes updates over one-way HTTP. | Near-instant; works through most proxies; simpler than WebSockets. | One-way only; holds a worker process or async task for each connected client. |
| C. WebSocket | Bidirectional channel. | Instant; extensible. | Most complex; needs an ASGI deployment and separate channel/state handling; more to secure. |

**Recommendation (not approved):** A for the first event with a short interval for active competitors and a longer interval for spectators, with strong response caching. Move to B if measured load or user feedback requires it. The leaderboard API must not change shape when the transport changes.

**Confirm:** the transport, the acceptable update delay, and the expected concurrent viewer count.

---

### D-09 — Live challenge deployment and isolation

**Status:** Open
**What must be confirmed by the project owner:** which live challenge types are needed, how targets are provisioned, and how they are isolated from the main application and from each other.

**Current state:** the challenge model can store a delivery type and connection information. Nothing else is designed or built.

**Questions to answer**

1. Which live challenge types are in scope (web app, remote service, other)?
2. Is a target shared by all competitors, or provisioned per competitor or per team?
3. Are targets started on demand, or running for the whole event?
4. Where do targets run (separate hosts, separate network, containers), and how are they isolated from the application database and internal network?
5. What limits apply to target resources, lifetime and traffic?

**Recommendation (not approved):** run live targets on separate hosts in a network segment that cannot reach the application database, internal services or other targets; never run competitor-facing vulnerable software on the application host. Treat this as an integration point with its own threat model (T43 and the LC test group in [SECURITY_TESTING.md](../security/SECURITY_TESTING.md)) before any live challenge is deployed.

**Confirm:** the answers to the five questions before building provisioning.

---

### D-10 — Administrator roles and permission boundaries

**Status:** Open
**What must be confirmed by the project owner:** the final set of administrative roles and the permissions each holds.

**Current proposal:** the permission codes in [USER_ROLES_AND_PERMISSIONS.md](../product/USER_ROLES_AND_PERMISSIONS.md) §5 and five roles in [ADMINISTRATION.md](../modules/ADMINISTRATION.md) §6 (Event Administrator, Registration Reviewer, Challenge Author, Check-in Operator, Auditor). The model is permission-based, and roles are named bundles of permissions.

**Recommendation (not approved):** adopt permission-based checks from the start and treat roles as configurable bundles. Keep the separation between scoring adjustments, challenge authoring, registration review and audit viewing.

**Confirm:** the role list, the permission-to-role mapping, whether a superuser exists, and who may grant or revoke permissions.

---

### D-11 — Ticket revocation and replacement policy

**Status:** Open
**What must be confirmed by the project owner:** who can revoke a ticket, how a replacement is issued, and what happens to a used ticket.

**Questions to answer**

1. Which role or permission can revoke a ticket?
2. Is a replacement a new ticket row (recommended) or a re-activation of the old one?
3. If a ticket was checked in and the attendee lost access, can it be reissued? How is a duplicate check-in avoided?
4. Does revoking a ticket affect the attendee's registration or account?

**Recommendation (not approved):** revoke under `ticket.manage`; a replacement is always a new ticket row with its own identifier, and the old ticket is set to `REVOKED`; check-in history is kept on the old record; revoking a ticket does not change registration status. See [TICKETS_AND_CHECK_IN.md](../modules/TICKETS_AND_CHECK_IN.md).

**Confirm:** the four questions.

---

### D-12 — Challenge attachment retention and post-event access policy

**Status:** Open
**What must be confirmed by the project owner:** how long attachments stay available, and who can download them after the competition closes.

**Options**

- **A.** Available to approved competitors while the event is `ACTIVE` or `FROZEN`; removed when the event is `ARCHIVED`.
- **B.** Available to approved competitors indefinitely after the event, unless an administrator removes a file.
- **C.** Visible publicly after results are published (for example as a write-up archive).

**Recommendation (not approved):** A by default, because it reduces exposure of files and flags that may still be reused. B is a data-model-compatible configuration change. C must not expose flags or live targets.

**Confirm:** the option, the per-file override (if any), and the removal timing.

---

### D-13 — Competition privacy and public leaderboard display rules

**Status:** Open
**What must be confirmed by the project owner:** what competitor data appears publicly, to guests and to unauthenticated visitors.

**Questions to answer**

1. Is a competitor shown by display name or full name?
2. Is the university shown next to the competitor?
3. Can a competitor choose not to appear publicly and still compete?
4. What does an unauthenticated visitor see compared with a guest?
5. Are solve times shown, or only solve order?

**Recommendation (not approved):** show a display name (default: full name unless the competitor sets another) and university to authenticated competitors and guests; do not show email, student number or documents to anyone except administrators with the needed permission. Allow a competitor to opt out of public display if the owner wants. The public leaderboard endpoint must select only the approved fields.

**Confirm:** the five questions.

---

### D-14 — Scoreboard freeze usage

**Status:** Open
**What must be confirmed by the project owner:** whether the event uses a scoreboard freeze window, and if so, what participants see during it.

**Context:** FR-EVENT-05 makes the freeze optional and part of event configuration. The state `FROZEN` exists in the competition lifecycle. Without an owner rule, the freeze UI and the visibility of solves during `FROZEN` remain ambiguous.

**Options**

- **A.** No freeze by default; events may configure a freeze window. During `FROZEN`, submissions stop (or continue per config) while the public leaderboard is hidden until published.
- **B.** Freeze always used: the public leaderboard is hidden for the final N minutes; solves are only revealed on results publication.
- **C.** No freeze feature in the first release; `FROZEN` is not used.

**Recommendation (not approved):** A, with the default "freeze not used" and a configuration switch. During a configured freeze the backend hides the public leaderboard from non-administrators and keeps accepting or refusing submissions per the event configuration; admins still see the live board.

**Confirm:** whether freeze is used, its duration, whether submissions are accepted during freeze, and what guests see.

---

### D-15 — Data retention periods

**Status:** Open
**What must be confirmed by the project owner:** how long identification documents, registration data, submission attempts, check-in records, audit logs and truncated IP logs are kept.

**Context:** [DATA_PROTECTION.md](../security/DATA_PROTECTION.md) §6 proposes periods (documents 30–60 days after the event; registration identity data event + 1 year; submission attempts and check-in records event + 90 days; audit log event + 1 year minimum; truncated IPs 30–90 days). These are proposals; storing identity documents carries legal and privacy risk, and keeping them longer than needed is the main exposure.

**Options**

- **A.** Adopt the proposed periods as written.
- **B.** Shorten document retention (for example delete 14 days after the event) and adopt the rest as proposed.
- **C.** Keep documents until the next event for re-verification; keep everything else as proposed.

**Recommendation (not approved):** B or A — delete identification documents as early as the dispute window allows (30 days or less), keep competition records for result integrity, and record the decision so the deletion job can be implemented.

**Confirm:** each period, who approves early deletion, and how deletion from backups is handled.

---

## 3. Proposals and recommendations that are not confirmed requirements

These are technical proposals from the documentation. They can be adopted by implementers unless the owner objects, but they are not in the confirmed list in §1.

| Topic | Proposal | Where |
|---|---|---|
| Redis | Optional cache and temporary state; not required for the first phase | [SYSTEM_ARCHITECTURE.md](../architecture/SYSTEM_ARCHITECTURE.md) |
| Celery | Optional background tasks (email, expiry jobs); not required until a task needs it | [SYSTEM_ARCHITECTURE.md](../architecture/SYSTEM_ARCHITECTURE.md) |
| Ticketing | Tickets belong in `registrations`; validity derives from registration status | [TICKETS_AND_CHECK_IN.md](../modules/TICKETS_AND_CHECK_IN.md) |
| Leaderboard | Rebuildable projection over the score ledger; the ledger wins | [LEADERBOARD.md](../modules/LEADERBOARD.md) |
| Slot reservation | Single conditional `UPDATE ... WHERE reserved < limit` or `SELECT FOR UPDATE`; never read-then-write | [UNIVERSITY_ALLOCATIONS.md](../modules/UNIVERSITY_ALLOCATIONS.md) |
| First blood | Conditional claim inside the solve transaction plus a unique constraint | [SCORING_AND_FIRST_BLOOD.md](../modules/SCORING_AND_FIRST_BLOOD.md) |
| Competition states | The nine states listed in the consistency checklist | [COMPETITION_LIFECYCLE.md](../product/COMPETITION_LIFECYCLE.md) |
| Registration states | The eight states listed in the consistency checklist | [REGISTRATION_AND_VERIFICATION.md](../modules/REGISTRATION_AND_VERIFICATION.md) |
| Ticket states | The five states listed in the consistency checklist | [TICKETS_AND_CHECK_IN.md](../modules/TICKETS_AND_CHECK_IN.md) |
