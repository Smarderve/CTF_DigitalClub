# Project Owner Decisions — KIUT Cyber CTF

Questions that need the project owner's approval before or during implementation. Each entry gives the question, why it matters, the options, the recommended option, its trade-offs, and what changes in the documentation and code depending on the answer.

**Important:** a recommendation in this document is **not** a confirmed decision. Nothing here is approved until the owner records the choice in the decision register. Until then, implementers must not hard-code an assumed answer where the options differ in behaviour.

**Companion documents:** [DECISION_REGISTER.md](DECISION_REGISTER.md) (status and analysis for D-01 to D-15) · [ARCHITECTURE_BASELINE.md](../architecture/ARCHITECTURE_BASELINE.md) (what is confirmed versus pending) · [ARCHITECTURE_RISK_ASSESSMENT.md](ARCHITECTURE_RISK_ASSESSMENT.md) (risk of leaving each open) · [IMPLEMENTATION_READINESS.md](IMPLEMENTATION_READINESS.md) (what is blocked)

---

## How to answer

For each decision, choose an option (or write a variant) and record it:

| Decision | Approved option | Owner | Date | Notes |
|---|---|---|---|---|
| D-xx | | | | |

Then update [DECISION_REGISTER.md](DECISION_REGISTER.md): set the status to `Confirmed`, add the date and owner, copy the result into the affected documents, and remove the open question from the module documents. Change an ADR status to `Accepted` only when its linked decision is confirmed. An answer that adds a new rule (for example a new tie-break) should also be checked against the risk assessment.

Questions already answered in the project documentation (three user categories, individual competition, React/Django/PostgreSQL, Argon2id, five competitor and guest quotas, hybrid approval, backend as source of truth, `/api/v1/`, ledger-based scoring) are **not** repeated here.

**Decision groups in this document:**

1. [Critical architecture decisions](#1-critical-architecture-decisions) — D-01, D-02, D-03, D-10
2. [Competition business rules](#2-competition-business-rules) — D-04, D-05, D-06, D-07, D-14
3. [Security and privacy decisions](#3-security-and-privacy-decisions) — D-11, D-12, D-13, D-15
4. [Operational decisions](#4-operational-decisions) — D-08, plus the recovery and event-day operations confirmations
5. [Future enhancements](#5-future-enhancements) — D-09, plus optional capabilities that are not in the first release

---

## 1. Critical architecture decisions

These block or shape the first lines of code. Confirm them before Phase 1 (see [IMPLEMENTATION_PHASES.md](IMPLEMENTATION_PHASES.md)).

### D-01 — CTF engine: custom Django engine versus CTFd integration

**Question:** Should the competition features be built as the ten Django applications in this repository, or should the platform integrate or wrap CTFd?

**Why it matters:** it decides the whole codebase. Custom registration with university quotas, separate guest access, a ticket/check-in flow, the scoring model and the admin permission model are all specific to this project. Changing engines later is a rewrite (risk AR-30).

**Options**

| Option | Description |
|---|---|
| A. Custom Django engine (recommended) | Build events, challenges, submissions, scoring, leaderboard, tickets in this repository as a modular monolith. |
| B. Django + CTFd integration | Django owns registration, tickets and admin; CTFd owns challenges, submissions and scoring; synchronised users and data. |
| C. CTFd only with plugins/themes | Use CTFd for everything and extend it. |

**Recommendation:** **A — custom Django engine**, as proposed in [ADR-002](../decisions/ADR-002-CTF-ENGINE.md).

**Advantages of A:** one data model and one transaction boundary (a solve, ledger entry and first blood commit together); guest restrictions and quota rules are enforced exactly as specified; one authentication and permission model; one deployment and one backup; no synchronisation bugs; the team's Django skills carry the project after the event.

**Disadvantages of A:** the team builds and tests the CTF features itself; effort is higher than installing CTFd.

**Why not B/C:** CTFd has its own user, team and scoring model. The plugin interface is Flask-based and officially still under development, so deep integration would be fragile. Syncing users, solves and scores between two systems adds a consistency risk exactly where correctness matters most. Guest isolation and custom registration would have to be re-implemented anyway.

**What changes depending on the answer:** A keeps all architecture documents as written. B or C would require a new architecture, a data-synchronisation design, an integration ADR replacing ADR-002, and a new risk assessment. The API contract in this repository would become a facade over CTFd.

**Approval required:** yes — before backend skeleton.

---

### D-02 — Authentication: session cookie versus token authentication

**Question:** How should the React browser application authenticate to the Django API?

**Why it matters:** the credential mechanism determines CSRF protection, session storage, logout/revocation, admin security and the frontend API client. It is in every request path (risk AR-25).

**Options**

| Option | Description |
|---|---|
| A. Server-side session cookie + CSRF (recommended) | Django session cookie (`HttpOnly`, `Secure`, `SameSite=Lax`), CSRF token for unsafe methods; session record stored server-side; logout and password change invalidate it. |
| B. Token in an `Authorization` header | DRF token or JWT stored by the SPA (memory or storage), sent as `Authorization: Bearer ...`; no ambient cookie. |
| C. Hybrid | Session cookie for the browser app, token for any future API client. |

**Recommendation:** **A — session cookie with CSRF protection**, as proposed in [ADR-003](../decisions/ADR-003-AUTHENTICATION.md).

**Advantages of A:** the session lives on the server, so logout, revocation, idle timeout and password-change invalidation are immediate; credentials are not readable by JavaScript (`HttpOnly`); the same-origin React app and API make the cookie simple; no token refresh logic. With CSRF tokens, state-changing requests from another site are refused. A JWT in browser storage is exposed to any script injection (XSS), and a token in memory is lost on refresh.

**Disadvantages of A:** CSRF middleware and token handling must be configured and tested correctly; cross-origin deployment (separate frontend/backend domains) needs `SameSite` and CORS care; the API is less convenient for non-browser clients.

**Required controls for A:** `HttpOnly`, `Secure`, `SameSite=Lax` (or `Strict` for admin paths if compatible with the login redirect); CSRF token on every `POST/PUT/PATCH/DELETE`; session rotation on login and privilege change; idle and absolute expiry; invalidation on logout and password change; no credentials in URLs; login rate limit and generic error messages; admin accounts should use MFA where possible; session store protected and purged (INT-77).

**If B is chosen:** tokens must be sent in an `Authorization` header, stored with the same XSS care, have expiry and rotation, and the API must still enforce object-level permissions. The permission and service layers do not change.

**What changes depending on the answer:** A keeps the documented flow; B changes the auth classes, login/logout endpoints, frontend API client and the CSRF section of the API contract; C adds a token issuer. In all cases the 20 permission codes, service guards and test plan stay.

**Approval required:** yes — before any authentication code.

---

### D-03 — Dynamic scoring model

**Question:** Which initial scoring model should be used for dynamic challenges, and how are historical scores protected?

**Why it matters:** participants see points change and compare them to the final result. The model must be explainable and must never rewrite past awards (risk AR-05).

**Options**

| Option | Description |
|---|---|
| A. Fixed points for all challenges (recommended as fallback) | Every challenge has a constant value; simplest, no disputes over decay. Does not meet the hybrid fixed/dynamic requirement alone. |
| B. CTFd-style logarithmic decay, value frozen at each solve (recommended) | Points start at the configured base, fall as the number of solves grows, never below the configured minimum. Each solve locks the points awarded at that moment into the ledger. |
| C. Dynamic with retroactive recalculation | Points are recalculated for all solvers whenever the solve count changes; past ledger awards are adjusted. |

**How the recommended model works (B, [ADR-006](../decisions/ADR-006-DYNAMIC-SCORING.md)):**

- **Base and minimum:** each dynamic challenge has `initial_points` (base), `minimum_points` and decay parameters stored in `ScoringRule`; the strategy validates them at configuration time.
- **Solve count:** the value for a new solve is computed from `solve_count_before` — the number of solves already recorded before this one — so the first solver gets the highest value and later solvers get progressively less, clamped to `[minimum_points, base]`. The exact formula is a logarithmic decay with the parameters in the rule; it is a pure, unit-tested function (`ScoreStrategy.calculate(config, solve_count_before)`). Fixed challenges use `fixed`.
- **During the competition:** the challenge's displayed current value changes as more competitors solve it (a visible, expected effect). The value already awarded to each solver does not change.
- **Historical scores:** the ledger entry stores `points_delta` and a `scoring_context` snapshot. A later rule change or higher solve count never edits an existing entry. The leaderboard is built from the ledger.
- **Recalculations:** changing the formula or parameters affects future solves only. If the owner ever needs a retroactive change, it is a separate, audited operation that posts `RULE_REVALUATION` entries — never an edit or delete of ledger rows. No retroactive recalculation is the default.
- **Consistency:** a consistency check rebuilds totals from the ledger and is run before results publication.

**Advantages of B:** rewards early solves, keeps challenge values interesting, and remains fair because every award is final at solve time. **Disadvantages of B:** participants must understand that a displayed challenge value can fall; the owner must choose sensible initial/minimum points per challenge. A simple formula and a short participant note reduce disputes.

**What changes depending on the answer:** B enables the dynamic strategies after approval; A (fallback) keeps all challenges `fixed` until the model is approved; C would require redesigning the ledger's historical guarantee, adding revaluation entries for all affected solves and a new modification to the scoring architecture — not recommended.

**Approval required:** yes — before dynamic scoring is enabled or published to participants. Fixed scoring works without this decision.

---

### D-10 — Administrative roles and permission model

**Question:** Which administrative roles exist in the first release, and how are the 20 permission codes grouped for staff?

**Why it matters:** admin actions decide who is admitted, what challenges exist and what scores are final (risks AR-04, AR-21). Too many roles burden a small club; too few concentrate power and weaken accountability.

**Options**

| Option | Description |
|---|---|
| A. Fixed role bundles over the permission codes (recommended) | Keep the 20 permission codes as the enforcement unit; give staff named role bundles (canonical eight): Super administrator, Competition manager, Registration verifier, Registration approver, Challenge manager, Scoring administrator, Venue check-in operator, Auditor. A user may hold more than one bundle. |
| B. Simple three roles | Admin, Event manager, Check-in operator — coarse, over-grants some staff. |
| C. Sidebar-free granular per-user permissions only | Every permission assigned individually; maximum flexibility, high administration overhead and error risk. |

**Recommendation:** **A**, as proposed in [ADR-010](../decisions/ADR-010-ADMIN-PERMISSIONS.md). The permission codes remain the unit the backend checks; the eight bundles are assignable presets. Separation of duties is preserved: a verifier cannot approve, a scoring administrator cannot be the only approver of a large adjustment, nobody decides their own registration, the auditor has read/export only.

Also confirm for this decision:

- **Second-approver threshold for score adjustments:** propose that any adjustment above a set magnitude (for example 10% of the top score, or any adjustment after results publication) needs a second approver with `scoring.adjust`; the exact number is the owner's choice.
- **Who has `audit.read`:** propose that it is given to the Super administrator and the Auditor only.
- **Admin MFA:** recommended for all administrative accounts if D-02 is approved; at minimum for the Super administrator and Scoring administrator.

**Advantages of A:** least privilege with practical presets; works with the already-designed permission checks; auditable. **Disadvantages of A:** eight bundles sounds like a lot — it is only a preset list, and most staff hold one; the Super administrator can create additional bundles if needed.

**What changes depending on the answer:** A is the existing permission-code design plus the eight presets; B/C change the role seed data and the admin UI, not the endpoint guards. The threshold changes the scoring adjustment service and its tests.

**Approval required:** yes — before admin UI implementation.

---

## 2. Competition business rules

These affect how the event works for participants. They are the owner's domain decisions, not developer choices.

### D-04 — Tie-breaking rule

**Question:** How are two competitors with the same total score ranked?

**Why it matters:** ranks, first-blood-style bragging rights and possibly prizes depend on it; a post-event dispute is hard to settle without a rule fixed before the event (risk AR-06).

**Options**

| Option | Description |
|---|---|
| A. Total points only, shared rank | Simple but leaves many ties and an ambiguous next ranks. |
| B. Total points → number of solves → earliest time the final total was reached (recommended) | Deterministic: more solves wins a tie on points; if still tied, whoever reached the final score first ranks higher. |
| C. Total points → earliest time of the final scoring solve only | Rewards speed over breadth; fewer and clears ties where solve count differs. |

**Recommendation:** **B** (points, then solve count, then earliest time of the final scoring event). Every input is already stored (ledger total, solves, `last_solve_at`). The ranking function is pure and unit-testable.

**Advantages of B:** deterministic, rewards breadth and then speed, every input is already in the ledger/projection. **Disadvantages of B:** two competitors with the same points and number of solves are separated only by a timestamp; the competitor who solved a simpler set earlier can beat one who solved harder, fewer challenges at the same total — acceptable and explainable if published in the rules.

**What changes depending on the answer:** the tie-break is one rule in the leaderboard ranking function and its tests; it is shown in the event rules and documented in [LEADERBOARD.md](../modules/LEADERBOARD.md) §2. None is hard-coded until approved.

**Approval required:** yes — before the leaderboard is used live.

---

### D-05 — Registration fields and identity verification

**Question:** Which fields must a competitor and a guest provide, and when is a document or student ID required?

**Why it matters:** it drives the forms, the API contract and the personal data collected (risk AR-28). Collecting more than needed increases privacy exposure; collecting too little weakens verification.

**Options**

| Option | Description |
|---|---|
| A. Minimal required list (recommended) | Competitor: full name, email, password, university, registration number, college/department, year/programme, student ID details, consent. Guest: full name, email, password, university, consent. Document only when the event requires it. |
| B. Reduced | Competitor: full name, email, password, university, student ID/registration number, consent; no college/year fields. |
| C. Extended | Add document upload required for every competitor and a phone number. |

**Recommendation:** **A**, as already modelled in [DATA_DICTIONARY.md](../database/DATA_DICTIONARY.md) §4.1, with the document required only if the event configures it and deleted after the review/dispute window (D-15).

**Advantages of A:** enough to verify a KIUT or university student at the desk and by document; consistent with the registration model. **Disadvantages of A:** more fields to fill and more personal data to store; documents add sensitivity.

**What changes depending on the answer:** the field list is request validation without a schema change for B; C adds optional/required document and perhaps phone columns and stricter retention. The API examples in `API_SPECIFICATION.md` reflect A.

**Approval required:** yes — before registration forms are built.

---

### D-06 — Hints and hint costs

**Question:** Are hints free or do they cost points, and is there a limit per competitor?

**Why it matters:** a hint cost posts a `HINT` ledger entry; free hints are simpler and avoid score disputes over "I didn't mean to buy that hint" (D-06 affects the scoring path).

**Options**

| Option | Description |
|---|---|
| A. Free hints, optional unlock limit (recommended) | Unlocking does not change the score; each hint can require an approval or be visible to all competitors as a release. |
| B. Cost hints | Unlocking a hint posts a negative `HINT` ledger entry through `scoring.post_hint_cost()`; cost shown before confirming; optional per-challenge limit. |
| C. Mixed | Hints free by default; some challenges have a cost if the owner wants. |

**Recommendation:** **A** for the first event. The data model already supports a cost (`hint_unlocks`, `HINT` ledger entry, `challenges → scoring` optional edge) if the owner changes it later.

**Advantages of A:** no accidental point loss, simpler UI and less dispute handling. **Disadvantages of A:** hints do not act as a difficulty lever; challenges can still limit unlocks per competitor.

**What changes depending on the answer:** B/C activate the hint-cost path in `challenges.unlock_hint` (ledger entry plus leaderboard refresh in the same transaction). The ledger and data model do not need redesign.

**Approval required:** yes — only if hints are used in the event. If no hints are used at all, record that too.

---

### D-07 — Cancellation, slot release and reservation expiry

**Question:** What happens when an applicant cancels, is rejected, or never gets reviewed? How long does a reservation stay valid?

**Why it matters:** seats are finite and reserved before review. Without an expiry rule, unreviewed applications can hold seats and leave the venue empty (risk AR-14).

**Options**

| Option | Description |
|---|---|
| A. 72-hour review window with automatic expiry of stale reservations (recommended) | If a `SLOT_RESERVED`/`UNDER_REVIEW` application is not decided within 72 hours: expire it, release the slot, revoke any ticket, notify the applicant. |
| B. No automatic expiry | Staff review manually; no time-based release. |
| C. Shorter window (24 hours). | Faster turnaround, higher risk of dropping legitimate applicants who are waiting for documents. |

**Recommended release policy (for adoption with A or C):**

| Event | Slot | Ticket | Notes |
|---|---|---|---|
| Applicant cancels before approval | Released immediately | None | Re-application allowed within the registration window, subject to capacity. |
| Applicant cancels after approval, before the event opens | Released in the same transaction | `REVOKED` | The seat can be offered again; audit entry. |
| Applicant cancels after the event has started | Not released (no reallocation during play) | `REVOKED` | No score removed; account remains for history. |
| Rejected | Released in the same transaction | Any active ticket `REVOKED` | Reason shown to applicant. |
| Expired (if option A/C) | Released by the expiry job | Any active ticket `REVOKED` | Notification with the reason. |

**Advantages of A:** keeps seats moving during the registration period; predictable for applicants. **Disadvantages of A:** a scheduled job and clock-based state change are needed; an applicant who verifies slowly can lose a seat.

**What changes depending on the answer:** A/C add a scheduled expiry job (`release_stale_reservations`), a new reason code and tests; B is less work but needs a staff reminder process. Cancellation behaviour for approved registrations is the same in all options except the expiry timer.

**Approval required:** yes — before registration opens.

---

### D-14 — Scoreboard freeze usage

**Question:** Does the event use a scoreboard freeze window near the end, and if so what do participants see?

**Why it matters:** FR-EVENT-05 makes freeze optional and configurable; the `FROZEN` state exists. Without an owner rule, developers do not know whether to hide the public board or whether submissions are still accepted during freeze (risk AR-29).

**Options**

| Option | Description |
|---|---|
| A. Optional per event; default off (recommended) | Events may configure a freeze window. During `FROZEN`, the public leaderboard is hidden from non-administrators, administrators still see the live board, and submissions follow event configuration; results are revealed when published. |
| B. Always use a freeze of the last N minutes | Drama and fairness for final solves; more configuration and a UI state. |
| C. No freeze in the first release. | Simplest; `FROZEN` is not used. |

**Recommendation:** **A**: build the switch, default off, so the first release can run without freeze and later events can enable it.

**Advantages of A:** flexible, no surprise hidden board in the first event. **Disadvantages of A:** the freeze UI and tests must still be built if the switch exists, even if unused at first.

**What changes depending on the answer:** A requires the freeze visibility rule in the leaderboard selectors and tests; B adds a duration field and rules; C removes the `FROZEN` path from scope for the first release. Confirm whether submissions are accepted during freeze and what guests versus competitors see.

**Approval required:** yes — before the event configuration screen is finalized.

---

## 3. Security and privacy decisions

### D-11 — Ticket revocation and reissue

**Question:** Who can revoke a ticket, and can a ticket that has already been checked in be reissued or re-activated?

**Why it matters:** the QR ticket is a bearer token. Reissue is the recovery path for a lost phone, but allowing used tickets to become valid again can admit a second person or hide a duplicate check-in (risk AR-18).

**Options**

| Option | Description |
|---|---|
| A. Revoke with `ticket.manage`; reissue a not-checked-in ticket; a checked-in ticket requires an explicit audited override (recommended) | Normal reissue: old `REVOKED` first, then a new ticket with `replacement_of_id`, same transaction. A ticket already `CHECKED_IN` is refused unless an administrator with `ticket.manage` performs an explicit override with a mandatory reason; old check-in history is kept. |
| B. Never reissue a checked-in ticket | Simplest; a mistaken check-in must be resolved through a manual attendance record. |
| C. Allow reissue at any time after revoking | Convenient but weakens single-entry control. |

**Recommendation:** **A**, with the override limited to the Super administrator role if D-10 is approved as proposed.

**Advantages of A:** recovers lost phones without losing the audit trail; rejects the dangerous default. **Disadvantages of A:** the override path needs care and testing; a strict door procedure is still needed.

**What changes depending on the answer:** A is the documented flow; B disables the override branch and its permission; C removes the refusal and needs extra abuse checks.

**Approval required:** yes — before the ticket module is built.

---

### D-12 — Attachment retention and post-event access

**Question:** How long do challenge attachments stay available, and can they ever be public?

**Why it matters:** attachments may contain flags or reusable challenge artifacts; keeping them public after the event leaks material intended for competitors only (risk AR-20).

**Options**

| Option | Description |
|---|---|
| A. Available to approved competitors while the event is `ACTIVE`/`FROZEN`; removed on `ARCHIVED` (recommended) | Default from [ADR-008](../decisions/ADR-008-FILE-STORAGE.md); per-file override possible. |
| B. Available indefinitely to competitors unless an admin removes them | Convenient for practice, larger exposure. |
| C. Public archive after results | Shares write-ups/challenges publicly; must exclude flags and live targets. |

**Recommendation:** **A** by default. B is a configuration-compatible change. C, if ever chosen, must be a separate sanitised export, never the original attachment store.

**Advantages of A:** limits exposure, matches the principle that files live only as long as needed. **Disadvantages of A:** participants lose practice files after archiving unless the owner exports them deliberately.

**What changes depending on the answer:** the download access rule and the archive job; the storage layout does not change.

**Approval required:** yes — before archive behaviour is built.

---

### D-13 — Privacy and public leaderboard display

**Question:** What competitor information is public, to guests and to unauthenticated visitors?

**Why it matters:** the leaderboard is public during the event; publishing emails or registration numbers is a privacy harm, and hiding too much makes the scoreboard less useful (risk AR-29).

**Sub-questions and recommendation (not approved):**

| # | Question | Recommendation |
|---|---|---|
| 1 | Display name or full name? | Display name (defaults to full name if the competitor does not set one). |
| 2 | Show university? | Yes. |
| 3 | Can a competitor opt out of public display and still compete? | Allow opt-out from the public board (listed as "Anonymous" or hidden); administrators still see the real identity. |
| 4 | What does an unauthenticated visitor see? | Read-only public leaderboard with display name, university, score, solve count, rank; no emails, student numbers, documents or full solve feeds. |
| 5 | Solve times or only order? | Show solve order and times relative to the event start; first-blood marker; no personal trace data. |

**Never public under any option:** email, password, session data, student ID/registration number, uploaded documents, IP addresses, audit details, flag guesses.

**Advantages:** a public board with display names lets the club share results without publishing personal data. **Disadvantages:** an opt-out competitor stands out less on the public board, and the rules of prizes must still match the real person (handled by admins).

**What changes depending on the answer:** the public field allow-list in the leaderboard selector and the scoreboard UI; no schema change for the listed options.

**Approval required:** yes — before the public leaderboard is built.

---

### D-15 — Data retention periods

**Question:** How long are identification documents, registration data, submission attempts, check-in records, audit logs and truncated IP logs kept?

**Why it matters:** identity documents and personal data are the main privacy exposure; keeping them longer than necessary increases harm if the platform is breached (risk AR-28). The current table in [DATA_PROTECTION.md](../security/DATA_PROTECTION.md) §6 is an explicit proposal.

**Options**

| Option | Description |
|---|---|
| A. Adopt the proposed periods (recommended) | Documents 30–60 days after the event; registration identity data event + 1 year then anonymised; submission attempts and check-in records event + 90 days; audit event + 1 year minimum; truncated IP logs 30–90 days. |
| B. Shorter document retention | Delete documents within 30 days (or 14 days if no dispute is open); adopt the rest as proposed. |
| C. Keep documents until the next event | Re-use for re-verification; highest exposure. |

**Recommendation:** **A**, or **B** if the club prefers the lowest document exposure. Prefer deleting documents as soon as the dispute window closes; competition records (solves, ledger, results) can be anonymised while keeping the result.

**What changes depending on the answer:** the deletion job schedules, the retention table in `DATA_PROTECTION.md`, and the privacy notice. The backup rule (deletion also covers backups within the backup retention window, or the notice states backup copies expire with the cycle) must be recorded.

**Approval required:** yes — before registration opens and before any document upload is enabled.

---

## 4. Operational decisions

### D-08 — Real-time update transport

**Question:** How should the leaderboard, solve feed and admin queues update while the event is live?

**Why it matters:** it affects infrastructure, server load and frontend complexity (risk AR-23). It is an implementation choice with cost implications, so the owner should confirm the direction.

**Options**

| Option | Description |
|---|---|
| A. Polling first (recommended) | The frontend polls the leaderboard/feed/admin endpoints every few seconds with backoff; no extra infrastructure. |
| B. Server-Sent Events | One-way server push over HTTP; moderate complexity; needs long-lived request handling. |
| C. WebSockets | Bi-directional push; most complexity and infrastructure (ASGI, channels, optional Redis). |

**Recommendation:** **A**, as proposed in [ADR-007](../decisions/ADR-007-REALTIME-UPDATES.md). Poll at a few seconds during the event; increase the interval when idle or when the page is hidden. Move to SSE only if measured load or UX need justifies it. WebSockets are not justified by any current requirement.

**Advantages of A:** simple to build, cache-friendly, no new dependencies, works with the existing deployment. **Disadvantages of A:** updates are delayed by up to one polling interval and repeated requests add load; this must be measured on a prototype.

**What changes depending on the answer:** A needs no new infrastructure; B adds an ASGI/SSE endpoint and connection management; C adds ASGI, channels and likely Redis. The API endpoints and frontend feature components stay the same.

**Approval required:** yes if the answer differs from A; confirm A as the baseline for the first event.

---

### Operational confirmations (no product decision needed)

These are not new product questions, but the owner should name a responsible person or confirm the rule before the event:

| Item | Why it matters | Proposed default |
|---|---|---|
| Database backup and restore | A tested restore is the only protection against losing the result (AR-16, `DATA_PROTECTION.md` §7). | PITR for the live event; pre-event and post-event logical exports; encrypted backups; one restore test before the first event; a named owner. |
| Recovery after a database restore | A restore can resurrect revoked tickets or consumed check-ins (INT-78). | The recovery procedure states how attendance is re-verified at the desk; restored tickets are re-checked against the check-in register. |
| Email sender/provider | Verification and notifications depend on SMTP; an event-day outage must not block admission (AR-24). | Use a reliable transactional sender; keep the admin force-activate path; manual identity verification at the desk does not depend on email. |
| Admin accounts | Over-privileged or shared admin accounts remove accountability (AR-21). | Separate account per administrator; MFA for the Super administrator and Scoring administrator; no shared login. |
| Venue check-in fallback | Check-in depends on the venue device/network. | A printed attendance list or offline list of approved registrations as the documented fallback; the scan result is authoritative once imported. |

---

## 5. Future enhancements

### D-09 — Live challenge deployment and isolation

**Question:** Are live (interactive target) challenges part of the first event, and how should the Django application interact with them without exposing its own infrastructure?

**Why it matters:** the core application holds the database, accounts and flags. Live targets are vulnerable by design; if they share a network or credentials with the main application, a solved target can become a path to the platform (risk AR-26). If live challenges are required for the first event, this decision becomes critical instead of future.

**Options**

| Option | Description |
|---|---|
| A. Static challenges only for the first event; live boundary documented for later | No live target infrastructure; the Django app only stores connection details and links; safest and simplest for a first event. |
| B. Isolated per-challenge network on separate hosts (recommended if live challenges are in scope) | Each live challenge runs on its own host/network segment, no shared credentials or database access, outbound-only linkage from the main app; the app shows a validated connection detail/link-out. |
| C. Shared target host/VLAN | Lower cost, weak isolation; not recommended. |
| D. Managed/external CTF live-challenge platform | Lower maintenance, recurring cost and a third-party dependency; still must be isolated from the main app. |

**Recommendation:** **A for the first event**, with **B** as the required model when live challenges are added. [ADR-009](../decisions/ADR-009-CHALLENGE-ISOLATION.md) defines the boundary only; no full deployment design is produced in this task.

**Advantages of A/B:** protects accounts, flags and scores; the main app remains a normal web service. **Disadvantages of A/B:** live challenges need separate infrastructure and an operator; C's low cost carries unacceptable lateral-movement risk.

**What changes depending on the answer:** A keeps live targets out of scope for the first release and the `live` delivery type behind a flag; B requires a separate network design, target lifecycle, health checks and link-out contract; C/D change the deployment and risk profile substantially.

**Approval required:** yes — answer A or B before the challenge module scope is fixed.

---

### Optional capabilities not in the first release

These are deliberately **not** decisions required now. They are recorded so nobody assumes them silently:

- **UI/UX customisation, public archive, write-ups:** not in scope unless the owner asks; a public archive (D-12 option C) would require sanitisation.
- **Team competitions, multiple simultaneous live events, automated judging of non-flag tasks:** outside the current requirements; would need a new domain design.
- **MFA for all competitor accounts:** recommended for admins only; competitor MFA is optional and can be added later.
- **Registration CAPTCHA / bot protection:** not required; email verification, rate limiting and manual review are the current controls.

---

## 6. Decisions the owner does not need to make

The following were resolved in the Task 03 review at developer level; they do not change product behaviour and need no approval:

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
| Hint-cost caller path F-13 | Closed list of ledger-mutating callers; caller refreshes the projection. |
| Idempotency of flag submissions | Natural key `(challenge_id, user_id)` plus attempt log; no extra idempotency key. |
| Import-linter and service-layer tests | Planned implementation controls (see [IMPLEMENTATION_READINESS.md](IMPLEMENTATION_READINESS.md)). |

---

## 7. What blocks what

| If undecided | Blocked work |
|---|---|
| D-01 | Backend skeleton, database models, any competition endpoint |
| D-02 | Authentication, session API, frontend auth state, admin login |
| D-03 | Enabling any dynamic challenge; fixed challenges can still be built |
| D-10 | Admin UI roles, role seed data, approval threshold for score corrections |
| D-05, D-07 | Registration forms, cancellation and expiry job, opening registration |
| D-04 | Live leaderboard ranking |
| D-11, D-12 | Ticket reissue path, archive behaviour |
| D-13, D-14, D-15 | Public leaderboard display, freeze UI, document deletion job and privacy notice |
| D-08 | Only if a transport other than polling is desired; polling is the default baseline |
| D-09 | Only if live challenges are required for the first event; static challenges are unaffected |

See [IMPLEMENTATION_READINESS.md](IMPLEMENTATION_READINESS.md) for the full status by area.
