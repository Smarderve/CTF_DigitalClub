# Database Design — KIUT Cyber CTF

A conceptual design. It identifies the important entities, their relationships, the constraints that protect competition integrity, and which data is historical versus derived.

**This is not a schema.** No models or migrations exist. Field lists are indicative. Confirm details during implementation, and update this document in the same change.

Database: PostgreSQL.

---

## 1. Design principles

| # | Principle |
|---|---|
| DB1 | The database is the last line of defence. Uniqueness, foreign keys and check constraints exist in the schema, not only in application code. |
| DB2 | Historical competition records are append-only. Never update a solve timestamp, a ledger entry or an audit entry in place. |
| DB3 | Derived data (totals, ranks, solve counts) may be recomputed. If a derived value disagrees with its source, the source wins. |
| DB4 | Capacity counters must be safe under concurrency. |
| DB5 | Time is stored in UTC. Display timezone belongs to the event. |
| DB6 | Personal data is minimised and separated from competition data where practical. |

## 2. Entity groups

```mermaid
flowchart TB
    subgraph Identity
        U[User]
        UP[UserProfile]
        AP[AdministratorPermission]
    end
    subgraph Event
        EV[Event]
        UNI[University]
        ALLOC[UniversityAllocation]
        REG[Registration]
        VER[RegistrationVerification]
        TIC[Ticket]
        CHK[CheckIn]
        ANN[Announcement]
    end
    subgraph Competition
        CAT[ChallengeCategory]
        CH[Challenge]
        ATT[ChallengeAttachment]
        HINT[ChallengeHint]
        FLAG[ChallengeFlag]
        SUB[Submission]
        SOL[Solve]
        LED[ScoreLedgerEntry]
        FB[FirstBlood]
        LBE[LeaderboardEntry]
    end
    subgraph Governance
        AUD[AuditLog]
        SNAP[ResultsSnapshot]
    end

    U --> UP
    U --> AP
    U --> REG
    REG --> UNI
    REG --> EV
    REG --> VER
    REG --> TIC
    TIC --> CHK
    EV --> ALLOC
    UNI --> ALLOC
    EV --> ANN
    EV --> CAT
    CAT --> CH
    CH --> ATT
    CH --> HINT
    CH --> FLAG
    U --> SUB
    CH --> SUB
    SUB --> SOL
    U --> SOL
    CH --> SOL
    SOL --> LED
    SOL --> FB
    CH --> FB
    LED --> LBE
    U --> LBE
    EV --> SNAP
```

## 3. Entities

### 3.1 Identity

**User**
- Purpose: authentication identity for the platform.
- Key fields: unique email, password hash (Argon2id), account state (`PENDING_VERIFICATION`, `ACTIVE`, `SUSPENDED`, `DEACTIVATED`), email verification timestamp, last login, created/updated.
- Constraints: unique email (case-insensitive), account state in an allow-listed set.
- Notes: never stores an event role. Roles belong to `Registration`.

**UserProfile**
- Purpose: person-level data used for the event.
- Key fields: user (1:1), full name, display name, contact number (optional), preferred language.
- Constraints: one profile per user.
- Notes: display name defaults to full name and is shown on the public leaderboard with university, unless the competitor opted out (D-13 accepted). Opt-out excludes the competitor from public listing only; score and internal rank are unchanged. Phone is not collected (D-05).

**AdministratorPermission**
- Purpose: assignment of an administrative permission to a user, optionally scoped to an event.
- Key fields: user, permission code, event (nullable = global), granted by, granted at, revoked at.
- Constraints: unique (user, permission code, event) for active grants.
- Notes: the permission codes and eight role bundles are accepted (D-10) in [USER_ROLES_AND_PERMISSIONS.md](../product/USER_ROLES_AND_PERMISSIONS.md) §5.1–§5.2. Permission codes are the enforcement unit; only Super Administrators grant or revoke roles.

### 3.2 Event and allocation

**Event**
- Key fields: name, slug, state, timezone, registration opens/closes, starts/ends, event-state freeze time (nullable), scoreboard freeze flag (D-14: optional, default OFF), scoring mode, visibility settings, rules text.
- Constraints: end after start; registration close not after start; state in the allow-listed state set.
- Notes: holds configuration, not results.

**University**
- Key fields: name, short name, type (`KIUT` / `OTHER`), active flag.

**UniversityAllocation**
- Purpose: per-event capacity for a university, separated by audience.
- Key fields: event, university, competitor_limit, guest_limit (nullable = unlimited), competitor_reserved, guest_reserved.
- Constraints: unique (event, university); limits `>= 0` or `NULL`; reserved counters `>= 0`; **reserved must not exceed the limit** — enforced by a check constraint and by a locked update.
- Notes: `reserved` counts approved **and** in-review reservations, because a slot is held from submission. See §5.

**Registration**
- Purpose: a user's application to a specific event in a specific audience.
- Key fields: event, user, audience (`COMPETITOR` / `GUEST`), university, status, submitted at, decided at, decided by, decision reason, full name snapshot, email snapshot, university registration number (competitor), student ID details, document reference, display name at registration.
- Constraints: unique (event, user); unique (event, university registration number) for competitors — so one competitor identity cannot hold two seats at one university; status in the allow-listed set; competitor rows must have a registration number.
- Notes: snapshots of name and email are intentional. If the user later edits their profile, the registration record preserves what was reviewed.

**RegistrationVerification**
- Purpose: the review record, separate from the decision.
- Key fields: registration, verification type (`DOCUMENT`, `IDENTITY`, `UNIVERSITY_ENROLMENT`), outcome, notes, verified by, verified at.
- Notes: multiple verifications per registration; the decision references them.

**Ticket**
- Key fields: event, registration, reference (unique, unguessable), status, issued at, revoked at, revoked by, revoke reason, replacement_of.
- Constraints: unique reference; unique (event, registration) for the active ticket; status in `ISSUED`, `VALID`, `CHECKED_IN`, `REVOKED`, `INVALID`.
- Notes: the QR encodes only the reference (plus a signed component if chosen), never personal data. See [TICKETS_AND_CHECK_IN.md](../modules/TICKETS_AND_CHECK_IN.md).

**CheckIn**
- Key fields: ticket, event, checked in at, operator, device context, outcome.
- Constraints: **one successful check-in per ticket** — a partial unique index on ticket where outcome is successful.
- Notes: failed attempts are also recorded, for operator support and abuse detection.

**Announcement**
- Key fields: event, title, body, visibility (`PUBLIC`, `PARTICIPANTS`), published at, published by, unpublished at.

### 3.3 Competition

**ChallengeCategory**
- Key fields: event, name, slug, description, display order, `is_active` flag, created_at, updated_at.
- Constraints: unique `(event, slug)` and unique `(event, name)`.
- Notes: categories belong to an event. The eight official categories (`crypto`, `web`, `pwn`, `forensic`, `osint`, `reversing`, `quantum`, `blockchain`) are created per event by `ensure_official_categories`. `Challenge.category` is a `PROTECT` foreign key so deleting a referenced category is refused and inactive legacy categories keep their challenge links. Migration `0007` maps unambiguous legacy names/slugs and preserves uncertain legacy values on inactive categories for manual review.

**Challenge**
- Key fields: event, category, name, slug, description, difficulty (`EASY`/`MEDIUM`/`HARD`/`INSANE` or an event-defined scale), delivery type (`STATIC` only in the first release, D-09), scoring mode (`FIXED`/`DYNAMIC`; `fixed` and `logarithmic_decay` enabled, D-03), initial/base points, minimum points and decay span (dynamic), hint access limit (optional, D-06), solve count cache, availability flag, available_from, available_until, publication status, created by, created at, updated at.
- Constraints: unique (event, slug); base points `> 0`; minimum points `<=` base points; available window ordered.
- Notes: `solve_count` is derived and may be recalculated from `Solve`. It is cached for listing performance.

**ChallengeAttachment**
- Key fields: challenge, storage key, original filename, content type, size, checksum, uploaded by, uploaded at, public flag (always private for competitors).
- Constraints: checksum recorded for integrity; size within the configured limit.
- Notes: the storage key is generated. The client filename is metadata only. Original attachments are available to eligible competitors only while the event is `ACTIVE` or `FROZEN`, and removed from active storage when the event reaches `ARCHIVED` (D-12 accepted).

**ChallengeHint**
- Key fields: challenge, order, text, unlock rule (`FREE` only in the first release), cost points (nullable, must be NULL in the first release), visible after first blood (optional).
- Notes: hints are free with optional per-challenge access limits (D-06 accepted). Guests cannot access hints. No `HINT` ledger entry is created in the first release; the nullable cost field keeps the model extensible for future paid hints without enabling them.

**ChallengeFlag**
- Purpose: the expected answer(s) and matching configuration, isolated from the challenge row.
- Key fields: challenge, value or hash, matching rule (case sensitivity, trim whitespace, prefix rule), is_primary, created by, created at.
- Constraints: at least one active flag per available challenge; flag values excluded from every read serialiser.
- Notes: isolating flags in their own table makes accidental exposure through the challenge serialiser much less likely. Storage form (hashed or not) is an implementation decision.

**Submission**
- Purpose: the attempt log.
- Key fields: event, challenge, user, submitted flag (truncated or hashed per policy), outcome (`CORRECT`, `INCORRECT`, `DUPLICATE`, `REJECTED_STATE`, `REJECTED_NOT_ELIGIBLE`, `RATE_LIMITED`), submitted at, source IP (hashed or truncated per policy), request id.
- Constraints: none on uniqueness — every attempt is recorded.
- Notes: attempt history supports abuse analysis and competitor support. Submission attempts are retained until event end + 90 days (D-15 accepted).

**Solve**
- Purpose: the authoritative record that a competitor solved a challenge.
- Key fields: event, challenge, user, solved at, points awarded (snapshot), ledger entry reference.
- Constraints: **unique (challenge, user)**; user must be the submitter, derived from the session.
- Notes: append-only. A solve is not deleted for a normal score correction; a disqualification is represented by a ledger correction and a status, not by deletion.

**ScoreLedgerEntry**
- Purpose: the append-only scoring history.
- Key fields: event, user, challenge (nullable for event-level adjustments), entry type (`SOLVE`, `ADJUSTMENT`, `PENALTY`, `BONUS`, `REVERSAL`), points delta, resulting total snapshot (optional, for audit), cause (`SOLVE`, `ADMIN_CORRECTION`, `RULE_REVALUATION`), reason (required for administrative entries), actor (nullable for system entries), created at, previous entry reference (for corrections).
- Constraints: append-only by policy; no update or delete path in the application.
- Notes: a reversal is a new entry, not a mutation. This is what makes the audit defensible.

**FirstBlood**
- Key fields: event, challenge, user, solve reference, achieved at.
- Constraints: **unique (challenge)** — exactly one first blood per challenge.
- Notes: assignment uses a conditional insert or a locked update inside the solve transaction. See [SCORING_AND_FIRST_BLOOD.md](../modules/SCORING_AND_FIRST_BLOOD.md).

**LeaderboardEntry** (projection)
- Key fields: event, user, total score, solved count, last solve at, rank, computed at.
- Constraints: unique (event, user).
- Notes: **derived and disposable.** Rebuildable from `ScoreLedgerEntry`, `Solve` and `FirstBlood`. Never the authority.

**ResultsSnapshot**
- Key fields: event, published at, published by, payload (standings and per-challenge results), version.
- Notes: immutable once published. A correction requires a new snapshot, keeping the earlier one.

### 3.4 Governance

**AuditLog**
- Key fields: actor (nullable for system), action code, target type, target id, event, before state (filtered), after state (filtered), reason, request id, IP (truncated), created at.
- Constraints: append-only; no update or delete path.
- Notes: never contains passwords, session identifiers, flags, tokens or document contents.

## 4. Key relationships

| Relationship | Cardinality | Rule |
|---|---|---|
| Event → UniversityAllocation | 1 : N | Capacity is per event |
| Event → Challenge | 1 : N | Challenges belong to one event |
| Challenge → ChallengeFlag | 1 : N | Multiple flags allowed, one primary |
| Event + User → Registration | 1 : 1 per pair | One application per user per event |
| Registration → Ticket | 1 : 1 active | One active ticket per attendee per event |
| Ticket → CheckIn | 1 : 1 success | Single-use admission |
| Challenge + User → Solve | 1 : 1 | One solve per competitor per challenge |
| Challenge → FirstBlood | 1 : 1 | Exactly one first solver |
| Solve → ScoreLedgerEntry | 1 : 1 minimum | One award per solve; later corrections add entries |
| User → ScoreLedgerEntry | 1 : N | The score history |

## 5. Capacity and reservation semantics

The slot model must be explicit, because it governs behaviour.

| Concept | Definition |
|---|---|
| `competitor_limit` | Seats available for competitors from this university in this event. `NULL` = unlimited (guests only in the initial policy). |
| `competitor_reserved` | Count of registrations currently **holding** a seat: statuses `SLOT_RESERVED`, `UNDER_REVIEW`, `APPROVED`. |
| Available | `competitor_limit IS NULL` → unlimited; otherwise `competitor_limit - competitor_reserved`. |
| Release | Moving to `CANCELLED`, `REJECTED` or `EXPIRED` decrements `reserved`. |

Reservation must be a single atomic statement, for example a conditional update that succeeds only while `reserved < limit` (or `limit IS NULL`), returning the number of affected rows. A read-then-write pair without locking is not acceptable.

## 6. State transition fields

Registration status transitions are recorded on the row with timestamps, and mirrored to `AuditLog`:

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> SUBMITTED: submit
    SUBMITTED --> SLOT_RESERVED: capacity available
    SUBMITTED --> REJECTED: no capacity, applicant informed
    SLOT_RESERVED --> UNDER_REVIEW: queued for review
    UNDER_REVIEW --> APPROVED: administrator approves
    UNDER_REVIEW --> REJECTED: administrator rejects
    SLOT_RESERVED --> EXPIRED: 72-hour review window passes (D-07, release_stale_reservations)
    UNDER_REVIEW --> CANCELLED: applicant cancels
    APPROVED --> CANCELLED: applicant cancels after approval
    REJECTED --> [*]
    CANCELLED --> [*]
    EXPIRED --> [*]
    APPROVED --> [*]
```

Stock behaviour: `APPROVED` grants participant capabilities and issues a ticket. `REJECTED`, `CANCELLED` and `EXPIRED` release the seat and invalidate the ticket.

## 7. History vs derived data

| Record | Class | May be recalculated? |
|---|---|---|
| `Registration`, `RegistrationVerification`, decisions | Historical | No |
| `Solve`, `Submission`, `FirstBlood` | Historical | No |
| `ScoreLedgerEntry` | Historical, append-only | No (new entries only) |
| `AuditLog`, `ResultsSnapshot` | Historical | No |
| `CheckIn` | Historical | No |
| `LeaderboardEntry` | Derived | Yes, from the ledger |
| `Challenge.solve_count` | Derived cache | Yes, from `Solve` |
| `UniversityAllocation.reserved` | Derived counter | Yes, from registrations — but maintained transactionally |
| Current score of a competitor | Derived | Yes, sum of ledger entries |

## 8. Indexing plan (indicative)

| Table | Index | Reason |
|---|---|---|
| `Submission` | (challenge, user, submitted_at) | Per-user attempt views and rate checks |
| `Submission` | (event, submitted_at) | Monitoring and abuse analysis |
| `Solve` | unique (challenge, user) | Integrity and own-solve lookups |
| `Solve` | (event, solved_at desc) | Solve feed |
| `ScoreLedgerEntry` | (event, user, created_at) | Score computation |
| `LeaderboardEntry` | (event, total_score desc, last_solve_at asc) | Standings |
| `Registration` | (event, status, submitted_at) | Review queue |
| `Registration` | unique (event, user) | One application per event |
| `Ticket` | unique (reference) | Validation lookup |
| `CheckIn` | partial unique (ticket) where successful | Single use |
| `AuditLog` | (event, created_at desc), (target_type, target_id) | Audit browsing |
| `Challenge` | unique (event, slug) | Public URLs |

## 9. Integrity rules not expressible as simple constraints

These need a service-level guard plus a constraint where possible:

1. A registration's university must belong to the event's participating universities.
2. A solve cannot exist for a challenge whose event is not `ACTIVE` or `FROZEN` — enforced at insert time by the service.
3. The sum of a competitor's ledger entries must equal their reported score. A consistency check runs before results publication.
4. An allocation cannot be reduced below `reserved` without a forced, audited override.
5. A check-in cannot exist for a ticket whose registration is not approved.
6. A published results snapshot cannot be edited.

## 10. Backup and recovery

- Point-in-time recovery for PostgreSQL is expected for a live event.
- A logical export of the competition data is taken before the event and after results publication.
- Restore is tested, not assumed. See [DATA_PROTECTION.md](../security/DATA_PROTECTION.md).
- Restoring a database must not resurrect revoked tickets without a deliberate decision, because local check-in state may already be consumed.

## Related documents

- [Database architecture](../database/DATABASE_ARCHITECTURE.md) — logical design and concurrency rules
- [Entity relationships](../database/ENTITY_RELATIONSHIPS.md) — ER diagrams
- [Data dictionary](../database/DATA_DICTIONARY.md) — field-level definitions
- [Data integrity rules](../database/DATA_INTEGRITY_RULES.md) — constraints and `INT-xx` rules
- [Backend architecture](BACKEND_ARCHITECTURE.md) · [Backend design](BACKEND_DESIGN.md)
- [API architecture](API_ARCHITECTURE.md)
- [University allocations](../modules/UNIVERSITY_ALLOCATIONS.md)
- [Scoring and first blood](../modules/SCORING_AND_FIRST_BLOOD.md)
- [Tickets and check-in](../modules/TICKETS_AND_CHECK_IN.md)
- [Data protection](../security/DATA_PROTECTION.md)
- [ADR-004 Database design](../decisions/ADR-004-DATABASE-DESIGN.md)
