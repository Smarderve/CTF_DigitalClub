# Data Flow — KIUT Cyber CTF

How data moves through the system: who owns it, how it is classified, and which component decides each question. This document is the map; the detailed step-by-step flows are in [docs/workflows/](../workflows/).

**Status:** approved design reflecting decisions D-01 to D-15 (accepted 2026-12-15). Nothing is implemented.

---

## 1. Resource classification

Every API resource falls into one of six classes. The class decides who may read it and which serialiser is used.

| Class | Who may read | Examples | Where it is enforced |
|---|---|---|---|
| **Public** | Anyone, including anonymous | Event summary, schedule, rules, announcements marked public, public leaderboard, `universities` names | Public serialisers; no authentication required |
| **Authenticated (own)** | The authenticated user, for their own record only | Own profile, own registration status, own ticket, own account settings | Session identity; object ownership |
| **Competitor-only** | Approved competitors for the event (plus permitted administrators) | Challenge descriptions, attachments, hints, flag submission, own submissions and solves | Function-level role check + registration status + state guards |
| **Guest-only** | Approved guests (and broader audiences where marked public) | Spectator dashboard data: public challenge metadata, leaderboard, public activity, own ticket | Role check; guest-safe serialisers |
| **Administrator-only** | Staff with the specific permission | Registration documents, review queue, flags, scoring adjustment, audit log, permissions | Function-level permission + object scope + audit |
| **Secret backend** | Never leaves the server | Expected flags, password hashes, session identifiers, recovery tokens, document file bytes (except to authorised review endpoints), signing keys | No serialiser; flag table isolation; hashed storage; logs filtered |

### 1.1 Role-to-resource matrix

Legend: ✓ allowed · ✗ refused · (P) public fields only · (L) limited by ownership or configuration

| Resource | Anonymous | Guest | Competitor | Administrator |
|---|---|---|---|---|
| Event public summary | (P) | ✓ | ✓ | ✓ |
| Public announcements | (P) | ✓ | ✓ | ✓ |
| Challenge name, category, difficulty | ✗ | ✓ | ✓ | ✓ |
| Challenge points | ✗ | (P) | ✓ | ✓ |
| Challenge description | ✗ | ✗ | ✓ | ✓ (with `challenge.manage`) |
| Challenge attachments | ✗ | ✗ | ✓ (when open) | ✓ (with `challenge.file`) |
| Hints | ✗ | ✗ | ✓ (free, within per-challenge limit, D-06) | ✓ (with `hint.manage`) |
| Expected flag | ✗ | ✗ | ✗ | ✗ (not in any read response; flag config endpoints return metadata only) |
| Flag submission | ✗ | ✗ | ✓ (own account) | ✗ (unless also an approved competitor) |
| Own submissions / solves / score | ✗ | ✗ | ✓ | ✓ (own only) |
| Another competitor's submissions | ✗ | ✗ | ✗ | ✓ (L, `submission.monitor`) |
| Leaderboard / activity | (P) | ✓ | ✓ | ✓ |
| Own registration / ticket | ✗ | ✓ | ✓ | ✓ (own) |
| Another user's registration / documents | ✗ | ✗ | ✗ | ✓ (L, `registration.review`) |
| Ticket validation and check-in | ✗ | ✗ | ✗ | ✓ (L, `checkin.perform`) |
| Score adjustment / ledger | ✗ | ✗ | ✗ | ✓ (L, `scoring.adjust` / `audit.read`) |
| Audit log | ✗ | ✗ | ✗ | ✓ (L, `audit.read`) |
| Permissions administration | ✗ | ✗ | ✗ | ✓ (L, `admin.manage`) |

The canonical permission matrix is [USER_ROLES_AND_PERMISSIONS.md](../product/USER_ROLES_AND_PERMISSIONS.md) §6; this table shows the **data** view of the same rules.

---

## 2. High-level data flow

```mermaid
flowchart LR
    subgraph Browser
        FE[React SPA<br/>display only]
    end

    subgraph API["Django API /api/v1/"]
        AUTHZ[Authentication + permission checks]
        SVC[Domain services]
    end

    subgraph Data
        PG[(PostgreSQL<br/>authoritative data)]
        PRIV[(Private files<br/>challenge attachments,<br/>identity documents)]
    end

    FE -->|HTTPS JSON + session cookie + CSRF token| AUTHZ
    AUTHZ --> SVC
    SVC -->|read/write in transactions| PG
    SVC -->|store and serve with checks| PRIV
    SVC -->|role-filtered response| FE
    SVC -.->|optional cache| REDIS[(Redis)]
    SVC -.->|post-commit tasks| WORKER[Celery worker]
    WORKER -.optional.-> PG
```

| Question | Decided by | Never decided by |
|---|---|---|
| Who is the user? | Server-side session in `accounts` | Request body fields |
| What role for this event? | `registrations.role_for_event()` | Client state, hidden UI |
| May this admin perform this action? | `AdministratorPermission` row checked per request | Role name in the client |
| Is the event accepting submissions? | `events.accepts_submissions()` (state + server time) | Frontend countdown |
| Is a challenge open? | `challenges` (published + available + event state) | Client list |
| Is this flag correct? | `challenges.match_flag()` on the server | Client, response hints |
| How many points? | `scoring.calculate_challenge_value()` | Request body, frontend |
| Is the user already solved? | Unique constraint + `Solve` lookup | Client state |
| Who is first blood? | Conditional claim + unique constraint in the transaction | Timestamp from the client |
| What is the rank? | `leaderboard` from the ledger | Client sort |
| Is the ticket valid? | `registrations.validate_ticket()` + conditional update | QR content alone |

---

## 3. Data flow per operation

### 3.1 Registration

```mermaid
sequenceDiagram
    participant U as Applicant browser
    participant API as Django API
    participant REG as registrations
    participant UNI as universities
    participant ACC as accounts
    participant DB as PostgreSQL
    U->>API: POST /api/v1/registrations
    API->>API: validate shape (serializer)
    API->>REG: submit_registration(data)
    REG->>REG: validate fields, university active, uniqueness
    REG->>DB: BEGIN
    REG->>UNI: reserve_slot(event, university, audience) [same tx]
    UNI->>DB: conditional UPDATE allocation ... WHERE reserved < limit
    DB-->>UNI: affected rows
    alt capacity reserved
        UNI-->>REG: true
        REG->>DB: INSERT Registration (SLOT_RESERVED / UNDER_REVIEW)
        REG->>ACC: create pending account (if new email)
        REG->>DB: COMMIT
        REG-->>API: registration created
        API-->>U: 201 + status
    else no capacity
        UNI-->>REG: false
        REG->>DB: ROLLBACK
        REG-->>API: CapacityOutcome (guest_available?)
        API-->>U: 409 with code and guest option or contact route
    end
```

Detailed flow with review and decisions: [REGISTRATION_ARCHITECTURE.md](../workflows/REGISTRATION_ARCHITECTURE.md).

### 3.2 Challenge access

```mermaid
sequenceDiagram
    participant C as Competitor or guest browser
    participant API as Django API
    participant REG as registrations
    participant EV as events
    participant CH as challenges
    participant FS as Private file storage
    C->>API: GET /api/v1/challenges/{slug}
    API->>REG: role_for_event(user, event)
    REG-->>API: COMPETITOR | GUEST | None
    API->>EV: accepts_submissions / is_active (context)
    API->>CH: detail_for_actor(actor, challenge)
    CH->>CH: choose serializer by role BEFORE serialization
    alt competitor and challenge open
        CH-->>API: competitor shape (description, hints state, attachments metadata)
    else guest
        CH-->>API: guest shape (name, category, difficulty, points, solve_count)
    else not available
        CH-->>API: NotFound (404)
    end
    API-->>C: role-filtered JSON
    C->>API: GET /api/v1/challenges/{slug}/attachments/{id}
    API->>CH: open_attachment(actor, id)
    CH->>CH: re-check role, registration, event state, availability
    CH->>FS: stream file bytes with Content-Disposition: attachment
    CH-->>C: file stream (no public URL)
```

Detailed flow: [CHALLENGE_ACCESS_FLOW.md](../workflows/CHALLENGE_ACCESS_FLOW.md).

### 3.3 Flag submission and scoring

```mermaid
sequenceDiagram
    participant C as Competitor
    participant API as API
    participant SUB as submissions
    participant CH as challenges
    participant SC as scoring
    participant LB as leaderboard
    participant DB as PostgreSQL
    C->>API: POST /api/v1/submissions {challenge, flag}
    API->>API: shape allow-list (reject unknown fields)
    API->>SUB: submit_flag(actor, challenge, flag)
    SUB->>SUB: account ACTIVE, role COMPETITOR, registration APPROVED
    SUB->>SUB: event state + server deadline
    SUB->>CH: is_open(challenge)
    SUB->>SUB: rate limit check
    SUB->>SC: has_solve(user, challenge)? -> ALREADY_SOLVED if yes
    SUB->>CH: match_flag(challenge, flag)
    CH-->>SUB: true | false
    alt correct
        SUB->>DB: BEGIN
        SUB->>SC: record_valid_solve(actor, challenge_id, event_id, scoring_info)
        SC->>DB: INSERT Solve (unique challenge,user)
        SC->>DB: INSERT ScoreLedgerEntry (points, context)
        SC->>DB: INSERT FirstBlood ... WHERE not exists
        SUB->>LB: refresh_entry(user, event) [same tx, called by submissions]
        LB->>DB: UPDATE LeaderboardEntry
        SUB->>DB: INSERT Submission CORRECT
        SUB->>DB: COMMIT
        SUB-->>API: CORRECT, points, new_total, first_blood
        API-->>C: 201
    else incorrect
        SUB->>DB: INSERT Submission INCORRECT
        API-->>C: 200 INCORRECT
    end
```

Detailed flow: [SUBMISSION_AND_SCORING_FLOW.md](../workflows/SUBMISSION_AND_SCORING_FLOW.md).

### 3.4 Leaderboard

```mermaid
flowchart LR
    L[ScoreLedgerEntry] -->|sum / ranking| P[LeaderboardEntry projection]
    S[Solve] --> P
    F[FirstBlood] --> P
    R[Registration / UserProfile<br/>display fields per D-13] --> P
    P --> API[/api/v1/leaderboard/]
    P --> SNAP[ResultsSnapshot at publication]
    EV[Event state / freeze time] --> API
```

Detailed flow: [LEADERBOARD_FLOW.md](../workflows/LEADERBOARD_FLOW.md).

### 3.5 Ticket and check-in

```mermaid
sequenceDiagram
    participant O as Operator device
    participant API as API
    participant REG as registrations
    participant DB as PostgreSQL
    O->>API: POST /api/v1/checkin/validate {reference}
    API->>API: permission checkin.perform
    API->>REG: validate_ticket(reference)
    REG->>DB: SELECT ticket by reference (opaque)
    alt not found / registration not approved / revoked
        REG->>DB: INSERT CheckIn outcome FAILED
        REG-->>API: refusal result
        API-->>O: 200 with refusal state (NOT_FOUND, NOT_APPROVED, REVOKED)
    else already checked in
        REG-->>API: ALREADY_CHECKED_IN + original time
        API-->>O: 200
    else valid
        REG->>DB: UPDATE ticket SET checked_in_at = now() WHERE id = ? AND checked_in_at IS NULL
        DB-->>REG: rows affected
        alt 1 row
            REG->>DB: INSERT CheckIn SUCCESS (operator, timestamp)
            REG->>DB: COMMIT
            API-->>O: 200 VALID + attendee name, audience
        else 0 rows (race lost)
            API-->>O: 200 ALREADY_CHECKED_IN
        end
    end
```

Detailed flow: [TICKET_AND_CHECKIN_FLOW.md](../workflows/TICKET_AND_CHECKIN_FLOW.md).

---

## 4. Data lifecycle

| Data | Created by | Updated by | Retention / end of life |
|---|---|---|---|
| Account credentials | Registration / admin invite | Password change, state change | Kept while account exists; deactivated accounts keep history |
| Registration data and documents | Applicant submit | Admin verify/decide; applicant cancel | Registration identity data kept until event end + 1 year then anonymized where possible; identity documents deleted at event end + 14 days unless a dispute is open (D-15, [DATA_PROTECTION.md](../security/DATA_PROTECTION.md)) |
| University allocations | Admin | Admin | Per event; historical after archival |
| Challenge content | Admin | Admin (audited) | Archived with event; original attachments removed from active storage at `ARCHIVED` (D-12) |
| Submissions (attempts) | Competitor | none (append) | Event + review window; privacy decision documented |
| Solves, ledger, first blood | System in transaction | never (append only) | Permanent competition record |
| Leaderboard projection | System | Rebuilt any time | Disposable derived data |
| Results snapshot | System at publication | Immutable, new snapshot for correction | Permanent |
| Tickets, check-ins | System / operator | State changes only | Permanent record of admission |
| Audit log | Services | never (append only) | Permanent record |

---

## 5. Data that must never leave the server

| Data | Control |
|---|---|
| Expected flag values | Separate table, no read serialiser for any role, excluded from logs/errors/audit |
| Password hashes | Never serialised; only the password hasher reads them |
| Session identifiers | `HttpOnly` server-side session cookie; never in JSON, logs or JavaScript-readable storage |
| Recovery/verification tokens | Hashed at rest; plaintext only in the delivered email |
| Document contents | Streamed only to `registration.review`; download audited |
| Internal database ids | Not used as public identifiers where an opaque reference exists (tickets, logs) |

---

## 6. Client-to-server field rules

| Operation | Accepted from the client | Rejected from the client |
|---|---|---|
| Login | email, password | any user id or role |
| Registration | applicant fields per audience, university, event slug | status, slot counters, decision, role |
| Flag submission | challenge slug, flag | points, score, user_id, solved, first_blood, submitted_at, rank |
| Score adjustment (admin) | target, delta, type, reason, second approver | previous total, entry id to edit |
| Check-in | ticket reference | attendee id, timestamp, operator id |
| Leaderboard read | pagination and allow-listed filters | order by arbitrary field, score filters that alter data |

---

## Related documents

- [System architecture](SYSTEM_ARCHITECTURE.md)
- [API specification](../api/API_SPECIFICATION.md)
- [Workflows: registration](../workflows/REGISTRATION_ARCHITECTURE.md), [challenge access](../workflows/CHALLENGE_ACCESS_FLOW.md), [submission/scoring](../workflows/SUBMISSION_AND_SCORING_FLOW.md), [leaderboard](../workflows/LEADERBOARD_FLOW.md), [ticket/check-in](../workflows/TICKET_AND_CHECKIN_FLOW.md)
- [Security boundaries](../security/SECURITY_BOUNDARIES.md)
