# Entity Relationships — KIUT Cyber CTF

Entity relationship diagrams and cardinality rules for the logical database. The diagrams are split into four logical groups so each stays readable. Table ownership follows [DATABASE_ARCHITECTURE.md](DATABASE_ARCHITECTURE.md) §3.

**Status:** approved logical design reflecting decisions D-01 to D-15 (accepted 2026-12-15). No schema exists.

---

## 1. Relationship overview

```mermaid
flowchart LR
    subgraph Identity["accounts"]
        U[users]
    end
    subgraph Event["events"]
        EV[events]
    end
    subgraph Uni["universities"]
        UN[universities]
        UA[university_allocations]
    end
    subgraph Reg["registrations"]
        R[registrations]
        T[tickets]
    end
    subgraph Comp["challenges + submissions + scoring"]
        CH[challenges]
        SOL[solves]
        LED[score_ledger_entries]
    end
    subgraph Board["leaderboard"]
        LB[leaderboard_entries]
        SNAP[results_snapshots]
    end

    U --> R
    EV --> R
    UN --> R
    EV --> UA
    UN --> UA
    R --> T
    EV --> CH
    CH --> SOL
    U --> SOL
    SOL --> LED
    U --> LB
    EV --> SNAP
```

Ownership boundaries in words:

| Owner | Owns | Foreign keys out (to owners) |
|---|---|---|
| `accounts` | users, profiles, permissions, tokens, login attempts | none |
| `events` | events, announcements | none |
| `universities` | universities, allocations | `events` |
| `registrations` | registrations, documents, verifications, tickets, check_ins | `users`, `events`, `universities` |
| `challenges` | categories, challenges, attachments, hints, hint unlocks, flags, change logs | `events`, optionally `users` (unlocks) |
| `submissions` | submissions | `users`, `events`, `challenges` |
| `scoring` | scoring rules, solves, ledger entries, first bloods, score adjustments | `users`, `events`, `challenges` |
| `leaderboard` | leaderboard entries, exclusions, results snapshots | `users`, `events` |
| `audit` | audit logs | `users` (nullable actor) |

---

## 2. Identity, event and registration

```mermaid
erDiagram
    USERS ||--|| USER_PROFILES : "has one"
    USERS ||--o{ ADMINISTRATOR_PERMISSIONS : "is granted"
    USERS ||--o{ ACCOUNT_TOKENS : "owns"
    USERS ||--o{ LOGIN_ATTEMPTS : "generates"

    EVENTS ||--o{ ANNOUNCEMENTS : "has"

    UNIVERSITIES ||--o{ UNIVERSITY_ALLOCATIONS : "allocated in"
    EVENTS ||--o{ UNIVERSITY_ALLOCATIONS : "defines"
    UNIVERSITIES ||--o{ REGISTRATIONS : "receives"
    EVENTS ||--o{ REGISTRATIONS : "accepts"
    USERS ||--o{ REGISTRATIONS : "submits"

    REGISTRATIONS ||--o{ REGISTRATION_DOCUMENTS : "attaches"
    REGISTRATIONS ||--o{ REGISTRATION_VERIFICATIONS : "reviewed by"
    REGISTRATIONS ||--o{ TICKETS : "issued"
    TICKETS ||--o{ CHECK_INS : "validated by"
    USERS ||--o{ CHECK_INS : "operates"

    USERS {
        bigint id PK
        text email UK
        text password_hash
        text account_state
        timestamptz email_verified_at
    }
    USER_PROFILES {
        bigint user_id PK_FK
        text full_name
        text display_name
        boolean leaderboard_opt_out "D-13"
    }
    ADMINISTRATOR_PERMISSIONS {
        bigint id PK
        bigint user_id FK
        text permission_code
        bigint event_id FK "nullable"
        bigint granted_by_id FK
        timestamptz revoked_at
    }
    EVENTS {
        bigint id PK
        text slug UK
        text state
        timestamptz starts_at
        timestamptz ends_at
    }
    UNIVERSITIES {
        bigint id PK
        text short_name UK
        text type
        boolean active
    }
    UNIVERSITY_ALLOCATIONS {
        bigint id PK
        bigint event_id FK
        bigint university_id FK
        int competitor_limit "nullable = unlimited"
        int guest_limit "nullable = unlimited"
        int competitor_reserved
        int guest_reserved
    }
    REGISTRATIONS {
        bigint id PK
        bigint event_id FK
        bigint user_id FK
        bigint university_id FK
        text audience
        text status
        text registration_number_normalized "nullable, competitor"
    }
    TICKETS {
        bigint id PK
        bigint event_id FK
        bigint registration_id FK
        text reference UK
        text status
        timestamptz checked_in_at
    }
    CHECK_INS {
        bigint id PK
        bigint ticket_id FK
        bigint event_id FK
        bigint operator_id FK
        text outcome
        timestamptz created_at
    }
```

### 2.1 Cardinality and rules

| Relationship | Cardinality | Rule |
|---|---|---|
| `users` → `registrations` | 1 : N (one per event) | Unique `(event_id, user_id)` |
| `users` → `registrations` across events | 1 : N | The same account may apply to several events |
| `universities` → `registrations` | 1 : N | University must be `active` and have an allocation for the event |
| `events` + `universities` → `university_allocations` | 1 : 1 per pair | Unique `(event_id, university_id)` |
| `registrations` → `tickets` | 1 : N (at most one active) | Partial unique index on `(event_id, registration_id)` where status in `ISSUED`, `VALID`, `CHECKED_IN`; reissue creates a new row and sets the old one `REVOKED` |
| `tickets` → `check_ins` | 1 : N attempts, at most 1 success | Partial unique index on `(ticket_id)` where outcome = `SUCCESS` |
| `registrations` → `registration_documents` | 1 : N | Documents only for competitor registrations unless the event requires them for guests |
| `registrations` → `registration_verifications` | 1 : N | Verification is separate from the decision, so the verifier can differ from the approver |
| `users` → `administrator_permissions` | 1 : N | Unique active `(user_id, permission_code, event_id)` |

`event_id` on `check_ins` duplicates data reachable through `tickets → registrations`, but is kept for query simplicity and audit filtering; it must match the ticket's event (service check).

---

## 3. Challenges, submissions, scoring and first blood

```mermaid
erDiagram
    EVENTS ||--o{ CHALLENGE_CATEGORIES : "groups"
    EVENTS ||--o{ CHALLENGES : "contains"
    CHALLENGE_CATEGORIES ||--o{ CHALLENGES : "classifies"
    CHALLENGES ||--o{ CHALLENGE_ATTACHMENTS : "ships"
    CHALLENGES ||--o{ CHALLENGE_HINTS : "offers"
    CHALLENGES ||--o{ CHALLENGE_FLAGS : "validates"
    CHALLENGES ||--o{ CHALLENGE_CHANGE_LOGS : "records"
    CHALLENGE_HINTS ||--o{ HINT_UNLOCKS : "accessed as"
    USERS ||--o{ HINT_UNLOCKS : "accesses"

    USERS ||--o{ SUBMISSIONS : "attempts"
    CHALLENGES ||--o{ SUBMISSIONS : "receives"
    EVENTS ||--o{ SUBMISSIONS : "scopes"

    USERS ||--o{ SOLVES : "solves"
    CHALLENGES ||--o{ SOLVES : "solved by"
    EVENTS ||--o{ SOLVES : "scopes"
    SOLVES ||--o| SCORE_LEDGER_ENTRIES : "awards"

    CHALLENGES ||--o| FIRST_BLOODS : "has one"
    SOLVES ||--o| FIRST_BLOODS : "wins"
    USERS ||--o{ FIRST_BLOODS : "holds"

    USERS ||--o{ SCORE_LEDGER_ENTRIES : "earns"
    EVENTS ||--o{ SCORE_LEDGER_ENTRIES : "scopes"
    CHALLENGES ||--o{ SCORE_LEDGER_ENTRIES : "references"
    SCORE_LEDGER_ENTRIES ||--o| SCORE_ADJUSTMENTS : "details"
    SCORE_LEDGER_ENTRIES ||--o{ SCORE_LEDGER_ENTRIES : "previous of correction"

    EVENTS ||--o{ SCORING_RULES : "configures"
    CHALLENGES ||--o| SCORING_RULES : "overrides"

    CHALLENGES {
        bigint id PK
        bigint event_id FK
        bigint category_id FK
        text slug
        text publication_status
        boolean available
        text delivery_type
        text scoring_mode
        int base_points
        int minimum_points
        int solve_count "derived cache"
    }
    SOLVES {
        bigint id PK
        bigint event_id FK
        bigint challenge_id FK
        bigint user_id FK
        timestamptz solved_at
        int points_awarded
        bigint ledger_entry_id FK
    }
    SCORE_LEDGER_ENTRIES {
        bigint id PK
        bigint event_id FK
        bigint user_id FK
        bigint challenge_id FK "nullable"
        text entry_type
        int points_delta
        text cause
        text reason "required for admin"
        bigint actor_id FK "nullable"
        bigint previous_entry_id FK "nullable"
        jsonb scoring_context
        timestamptz created_at
    }
    FIRST_BLOODS {
        bigint id PK
        bigint challenge_id FK "partial UQ where voided_at IS NULL"
        bigint user_id FK
        bigint solve_id FK "UQ"
        timestamptz achieved_at
        timestamptz voided_at "nullable"
    }
    SCORE_ADJUSTMENTS {
        bigint id PK
        bigint ledger_entry_id FK_UK
        bigint second_approver_id FK "nullable"
        text approval_note
    }
    SUBMISSIONS {
        bigint id PK
        bigint event_id FK
        bigint challenge_id FK
        bigint user_id FK
        text outcome
        text submitted_value_digest "hashed/truncated"
        timestamptz submitted_at
    }
```

### 3.1 Cardinality and rules

| Relationship | Cardinality | Rule |
|---|---|---|
| `challenges` → `solves` | 1 : N | Unique `(challenge_id, user_id)` on `solves` |
| `solves` → `score_ledger_entries` | 1 : 1 for the award | The solve stores its award ledger entry; later corrections are new ledger rows referencing the previous one |
| `challenges` → `first_bloods` | 1 : 1 active (history may hold a voided row) | Partial unique `(challenge_id)` where `voided_at IS NULL` |
| `solves` → `first_bloods` | 1 : 0..1 | A solve wins at most one first blood |
| `users` → `score_ledger_entries` | 1 : N | Sum of `points_delta` is the score |
| `score_ledger_entries` → `score_adjustments` | 1 : 0..1 | Optional workflow metadata; ledger is the authority |
| `challenges` → `scoring_rules` | 1 : 0..1 | Optional per-challenge override of the event rule |
| `challenge_flags` → challenge content | 1 : N | At least one active flag before a challenge becomes available |
| `submissions` | N per user per challenge | Attempt log, no uniqueness; every attempt recorded |

**Ownership note:** `solves` belongs to `scoring`. `submissions` calls `scoring.record_valid_solve()`, which creates the solve inside the submission transaction, and then `submissions` calls `leaderboard.refresh_entry()` in the same transaction. `leaderboard` reads solves and ledger entries through `scoring` selectors; `scoring` does not import `leaderboard` (see [MODULE_DEPENDENCIES.md](../architecture/MODULE_DEPENDENCIES.md) §2.1).

**Correction chain:** `previous_entry_id` links a correction to the entry it corrects (or to the latest entry for the same target). It does not replace the old row. A `REVERSAL` entry points at the original award; a later `ADJUSTMENT` can point at the reversal.

---

## 4. Leaderboard, results and audit

```mermaid
erDiagram
    EVENTS ||--o{ LEADERBOARD_ENTRIES : "ranks"
    USERS ||--o{ LEADERBOARD_ENTRIES : "appears as"
    EVENTS ||--o{ LEADERBOARD_EXCLUSIONS : "hides"
    USERS ||--o{ LEADERBOARD_EXCLUSIONS : "excluded"
    EVENTS ||--o{ RESULTS_SNAPSHOTS : "publishes"
    USERS ||--o{ AUDIT_LOGS : "acts"
    EVENTS ||--o{ AUDIT_LOGS : "scopes"

    LEADERBOARD_ENTRIES {
        bigint id PK
        bigint event_id FK
        bigint user_id FK
        int total_score
        int solved_count
        timestamptz last_solve_at
        int rank
        timestamptz computed_at
    }
    LEADERBOARD_EXCLUSIONS {
        bigint id PK
        bigint event_id FK
        bigint user_id FK
        text reason
        bigint created_by_id FK
        timestamptz lifted_at
    }
    RESULTS_SNAPSHOTS {
        bigint id PK
        bigint event_id FK
        int version
        jsonb payload
        timestamptz published_at
        bigint published_by_id FK
    }
    AUDIT_LOGS {
        bigint id PK
        bigint actor_id FK "nullable"
        text action_code
        text target_type
        text target_id
        bigint event_id FK "nullable"
        jsonb before_state
        jsonb after_state
        text reason
        text request_id
        timestamptz created_at
    }
```

| Relationship | Cardinality | Rule |
|---|---|---|
| `events` + `users` → `leaderboard_entries` | 1 : 1 per pair | Unique `(event_id, user_id)`; derived and rebuildable |
| `events` + `users` → `leaderboard_exclusions` | 1 active per pair (or N history rows) | Unique active exclusion per `(event_id, user_id)`; hide and restore are audited |
| `events` → `results_snapshots` | N | Unique `(event_id, version)`; rows are immutable after insert |
| `users` → `audit_logs` | 1 : N | `actor_id` nullable for system actions |

---

## 5. Referential actions

| Foreign key | On delete |
|---|---|
| `registrations.user_id`, `registrations.event_id`, `registrations.university_id` | `RESTRICT` |
| `tickets.registration_id`, `check_ins.ticket_id` | `RESTRICT` |
| `solves.user_id`, `solves.challenge_id`, `score_ledger_entries.user_id`, `first_bloods.solve_id` | `RESTRICT` |
| `submissions.challenge_id`, `submissions.user_id` | `RESTRICT` |
| `challenge_attachments.challenge_id` | `RESTRICT` (draft challenge deletion handled in service) |
| `university_allocations.university_id` | `RESTRICT` |
| `registration_documents.registration_id` | `CASCADE` allowed only for a never-submitted draft |
| `audit_logs.actor_id` | `RESTRICT` (accounts are never deleted) |

Accounts are never deleted, so `RESTRICT` does not block account deactivation. `DEACTIVATED` is a state, not a delete.

---

## 6. Visibility of relationships in the API

| Relationship | Exposed in public API? |
|---|---|
| User → registration | Only the owner (own status) and staff with `registration.review` |
| Registration → documents | Never public; staff with `registration.review` |
| Challenge → flags | Never, to any role |
| Challenge → hints / attachments | Competitor only, when the challenge is open; guests and unauthenticated visitors never (D-06, D-12). Original attachments are available only while the event is `ACTIVE` or `FROZEN` and are removed from active storage at `ARCHIVED` (D-12) |
| Challenge → solves | Solve count and (where public) solver display names; no private user data |
| User → submissions / solves / ledger | The owner, and staff with the permission; never another competitor |
| Ticket → reference | The owner (via the own-ticket endpoint); operators validate by reference |
| Audit log | `audit.read` only |

---

## Related documents

- [Database architecture](DATABASE_ARCHITECTURE.md)
- [Conceptual database design](../architecture/DATABASE_DESIGN.md)
- [Data dictionary](DATA_DICTIONARY.md)
- [Data integrity rules](DATA_INTEGRITY_RULES.md)
