# Database Architecture — KIUT Cyber CTF

Logical database design for PostgreSQL. It defines how data is organised, which application owns each table, which records are authoritative, and how concurrency and integrity are handled. [DATABASE_DESIGN.md](../architecture/DATABASE_DESIGN.md) is the conceptual overview; this folder is the implementation-level reference for the future schema.

**Status:** approved logical design reflecting decisions D-01 to D-15 (accepted 2026-12-15). No Django models or migrations exist. Table names are logical names; physical Django model names may use singular form (for example `Challenge`). Field details are in [DATA_DICTIONARY.md](DATA_DICTIONARY.md), relationships in [ENTITY_RELATIONSHIPS.md](ENTITY_RELATIONSHIPS.md), constraints in [DATA_INTEGRITY_RULES.md](DATA_INTEGRITY_RULES.md).

**Decision record:** [ADR-004 Database design](../decisions/ADR-004-DATABASE-DESIGN.md).

---

## 1. Principles

| # | Principle |
|---|---|
| D1 | PostgreSQL is the single authoritative datastore. No competition fact lives only in a cache, a worker or the frontend. |
| D2 | The database is the last line of defence: uniqueness, foreign keys, check constraints and partial unique indexes exist in the schema. |
| D3 | Historical records are append-only: solves, ledger entries, first blood, decisions, check-ins, audit entries. |
| D4 | Derived data is disposable: leaderboard rows, solve counts, reserved counters can be rebuilt or reconciled from their source. |
| D5 | Capacity counters and check-in state are changed with atomic conditional statements, never read-then-write. |
| D6 | Every table that belongs to the event is scoped by `event_id` (directly or through a parent). Multi-event data never mixes. |
| D7 | Time is `timestamptz` in UTC. Display timezone belongs to the event. |
| D8 | Personal data is minimised and separated from competition data where practical. |
| D9 | No hard delete of competition records. Draft-only rows that have never been used may be deleted. |
| D10 | One application owns each table. Other applications read through that owner's services/selectors, never by importing the model. |

---

## 2. Conventions

| Topic | Convention |
|---|---|
| Primary keys | `bigint` generated identity for internal joins |
| Public identifiers | Opaque where enumeration matters: event `slug`, challenge `slug`, ticket `reference` (random). No sequential id in public URLs for users, registrations, tickets or submissions |
| Foreign keys | `ON DELETE RESTRICT` (default) for anything referenced by history. `CASCADE` only for rows that are fully owned by a mutable parent (for example `RegistrationDocument` when a draft submission is discarded) |
| Enums | PostgreSQL `text` with a `CHECK` constraint or a Django `TextChoices`; never a free-form string. Canonical values are in [docs/README.md](../README.md) consistency checklist |
| Booleans | Explicit defaults where a default is a business rule; no nullable booleans |
| Timestamps | `created_at`, `updated_at` where mutable; `timestamptz`; database or application clock, one source per decision |
| Points | Integer (`integer` or `bigint`), never float |
| JSON | Only for validated configuration (`ScoringRule.params`) and filtered snapshots (`AuditLog`, `ResultsSnapshot.payload`). Never for core queryable relations |
| Case-insensitive unique | Functional unique index on `lower(email)` or a normalised column |
| Soft deletion | Not a general pattern. Accounts have `DEACTIVATED`; challenges have `ARCHIVED`; registrations have `CANCELLED` |

---

## 3. Table catalogue and ownership

### 3.1 Identity and access — owned by `accounts`

| Table | Purpose |
|---|---|
| `users` | Authentication identity: email, password hash, account state, verification timestamp, last login |
| `user_profiles` | Person data: full name, display name, preferred language, public leaderboard opt-out (D-13) |
| `administrator_permissions` | Active and revoked administrative permission grants, optionally scoped to one event |
| `account_tokens` | Email verification and password recovery tokens, stored hashed, single use, expiring |
| `login_attempts` | Durable per-email-hash and per-IP-hash counters for brute-force limits and lockout |

**Session data** uses Django's server-side session table (D-02 accepted). It is owned by the framework, not a domain module, and is never queried by domain code.

### 3.2 Events — owned by `events`

| Table | Purpose |
|---|---|
| `events` | Event configuration, schedule, current state, visibility settings, freeze time, check-in window |
| `announcements` | Event announcements with visibility (`PUBLIC`, `PARTICIPANTS`) and publish state |

Transition history is recorded in `audit_logs` (action `event.transition` with before/after state). No separate transition table is required; if one is added later it must be append-only.

### 3.3 Universities — owned by `universities`

| Table | Purpose |
|---|---|
| `universities` | Institution record: name, short name, type (`KIUT`, `OTHER`), active flag |
| `university_allocations` | Per event and university: competitor and guest limits and reserved counters |

Allocation change history is recorded in `audit_logs` (action `allocation.update` with previous and new values). A separate `AllocationHistory` table is **not** created; it would duplicate the audit log. See [ADR-004](../decisions/ADR-004-DATABASE-DESIGN.md).

### 3.4 Registrations, tickets and check-in — owned by `registrations`

| Table | Purpose |
|---|---|
| `registrations` | One application per `(event, user)`: audience, university, status, submitted data snapshot, decision |
| `registration_documents` | Uploaded identification or student documents linked to a registration (private storage key, metadata) |
| `registration_verifications` | Review records: type, outcome, notes, verifier, timestamp |
| `tickets` | One active ticket per approved registration: opaque reference, status, revocation and replacement links |
| `check_ins` | Every check-in attempt: ticket, event, operator, timestamp, outcome |

**Slot reservation representation:** a slot is held by a `registrations` row in status `SLOT_RESERVED`, `UNDER_REVIEW` or `APPROVED`, and counted by `university_allocations.<audience>_reserved`. There is no separate `slot_reservations` table: it would create a second source of truth for the same hold. The counter is the transactional guard; the registration rows are the list that can reconcile it. This is explained in §4 and [DATA_INTEGRITY_RULES.md](DATA_INTEGRITY_RULES.md) INT-06 to INT-11.

### 3.5 Challenges — owned by `challenges`

| Table | Purpose |
|---|---|
| `challenge_categories` | Event categories: official slug/name/description/order and active flag; unique `(event_id, slug)` and `(event_id, name)` |
| `challenges` | Challenge definition: `PROTECT` FK category, name, slug, description, difficulty, delivery type, scoring mode, points configuration, publication and availability |
| `challenge_attachments` | Private files linked to a challenge: storage key, metadata, checksum |
| `challenge_hints` | Hint text; free access in the first release (`unlock_rule = FREE`; paid modes disabled, D-06) |
| `hint_unlocks` | Per competitor per hint access record with timestamp; no ledger entry in the first release (D-06) |
| `challenge_flags` | Expected answers and matching rule, isolated from the challenge row |
| `challenge_change_logs` | Who changed what and when for fairness-relevant fields (points, flag configuration, availability, description) |

### 3.6 Submissions — owned by `submissions`

| Table | Purpose |
|---|---|
| `submissions` | Attempt log: every attempt with outcome, timestamp, request id and a protected form of the submitted value |

`Solve` is owned by `scoring` (§3.7) because it is the record that earns points.

### 3.7 Scoring — owned by `scoring`

| Table | Purpose |
|---|---|
| `scoring_rules` | Per event and optional per-challenge scoring configuration: mode/strategy key, validated parameters |
| `solves` | Authoritative record of a valid solve: event, challenge, user, solved at, points snapshot, ledger entry reference |
| `score_ledger_entries` | Append-only point movements: delta, type, cause, reason, actor, context snapshot, previous entry link |
| `first_bloods` | Exactly one first solver per challenge: challenge unique, user, solve reference, achieved at |
| `score_adjustments` | Optional 1:1 record for administrative adjustment metadata (approver, threshold) linked to a ledger entry; the ledger entry remains the authority |

Why `ScoreAdjustment` is separate and optional: the ledger entry already carries actor, reason, delta and type. The separate record holds workflow data (for example the second approver on a two-person adjustment) without widening every ledger row. It never replaces or duplicates the ledger.

### 3.8 Leaderboard — owned by `leaderboard`

| Table | Purpose |
|---|---|
| `leaderboard_entries` | Derived projection: event, user, total score, solved count, last solve at, rank, computed at |
| `leaderboard_exclusions` | Audited hide/restore records (event, user, reason, actor, timestamps) |
| `results_snapshots` | Immutable published results: version, payload, published at, published by |

### 3.9 Audit — owned by `audit`

| Table | Purpose |
|---|---|
| `audit_logs` | Append-only record of privileged actions, security events and decisions |

No `AdministrativeAction` table is needed: the audit log is that record, with `action_code`, `target_type`, `target_id`, `before_state`, `after_state`.

---

## 4. Concurrency design

PostgreSQL default isolation is `READ COMMITTED`. Under `READ COMMITTED`, a plain `SELECT` followed by `UPDATE` can lose an update or over-admit when two transactions run at once. Critical operations therefore use explicit locking or a single conditional statement.

| Operation | Mechanism | Why it is correct |
|---|---|---|
| Reserve a slot | In one transaction: `UPDATE university_allocations SET competitor_reserved = competitor_reserved + 1 WHERE event_id = :e AND university_id = :u AND (competitor_limit IS NULL OR competitor_reserved < competitor_limit)`; check affected rows = 1 | The row write serialises concurrent updates; the `WHERE` condition is re-evaluated against the committed row (PostgreSQL re-checks the condition after waiting for a concurrent writer). A second transaction gets 0 rows when the last seat was taken |
| Release a slot | Same transaction as the status change: conditional decrement guarded by `reserved > 0` | Counter never goes negative; check constraint as backstop |
| Flag validation and solve | `transaction.atomic()`; `INSERT Solve` relies on unique `(challenge_id, user_id)`; first-blood claim by conditional insert or update with a partial unique index on active `first_bloods(challenge_id)`. The optional challenge row lock (`SELECT ... FOR UPDATE`) is taken by `submissions` through `challenges.lock_for_submission()` before the write, never inside `scoring` | Unique constraint stops duplicate solve; the partial unique index allows exactly one active first blood, so the first committed valid solve wins |
| First blood | In the solve transaction: conditional insert `INSERT INTO first_bloods (challenge_id, user_id, solve_id, ...) ... ON CONFLICT (challenge_id) DO NOTHING` or `UPDATE ... WHERE NOT EXISTS` / unique `(challenge_id)` | Exactly one row per challenge; loser sees 0 affected rows |
| Check-in | Conditional `UPDATE tickets SET status='CHECKED_IN', checked_in_at=now(), checked_in_by=:op WHERE reference=:ref AND status IN ('ISSUED','VALID') AND checked_in_at IS NULL`; plus a partial unique index on `check_ins(ticket_id) WHERE outcome='SUCCESS'` | One success per ticket; loser receives `ALREADY_CHECKED_IN` |
| Adjust count | Conditional update with limit check; serialised on the allocation row | An allocation cannot be lowered below reserved without a forced, audited override |
| Ledger correction | Insert new row with `previous_entry_id`; `SELECT sum(points_delta)` inside the transaction | Totals always derivable; no history update |

**Alternative for reservation:** `SELECT ... FOR UPDATE` on the allocation row, then check and increment inside the transaction. Both are correct. The conditional update is the default because it needs one statement. Do not mix conventions in one code path.

**Deadlock avoidance:** lock rows in a consistent order (event → allocation → registration; challenge → solve → first blood). Keep transactions short; never call external services inside a transaction.

**Retry policy:** a serialisation/deadlock error (`40001`/`40P01`) may be retried at the outer service boundary once or twice with a short backoff for the slot reservation path; results must never depend on a retry for correctness. A duplicate-key violation on `solves` is not retried; it is translated to `ALREADY_SOLVED`.

---

## 5. Derived versus authoritative data

| Record | Class | Authority | Rebuild / reconcile from |
|---|---|---|---|
| `users`, `user_profiles`, `administrator_permissions` | Authoritative | Yes | — |
| `events`, `announcements` | Authoritative | Yes | — |
| `universities`, `university_allocations` limits | Authoritative | Yes | — |
| `university_allocations.*_reserved` | Derived counter (transactionally maintained) | No | Count of registrations in holding statuses per event/university/audience |
| `registrations`, `registration_documents`, `registration_verifications` | Historical | Yes | — |
| `tickets`, `check_ins` | Historical | Yes | — |
| `challenges`, `challenge_attachments`, `challenge_hints`, `challenge_flags` | Authoritative | Yes | — |
| `challenges.solve_count` | Derived cache | No | Count of `solves` per challenge |
| `submissions` | Historical (attempt log) | Yes | — |
| `solves`, `score_ledger_entries`, `first_bloods` | Historical, append-only | **Yes** | — |
| `leaderboard_entries` | Derived projection | No | `score_ledger_entries`, `solves`, `first_bloods` |
| `leaderboard_exclusions` | Authoritative (audit-backed visibility) | Yes | — |
| `results_snapshots` | Historical, immutable | Yes (once published) | — |
| `audit_logs` | Historical, append-only | Yes | — |

**Reconciliation rules**

1. `university_allocations.reserved` equals the count of registrations holding a slot. A management command reports drift; it does not auto-fix without an audit entry.
2. `leaderboard_entries.total_score` equals the sum of `score_ledger_entries.points_delta` for the user and event.
3. `leaderboard_entries.solved_count` equals the count of `solves` for the user and event.
4. `challenges.solve_count` equals the count of `solves` for the challenge.
5. Any mismatch makes the derived value wrong. Rebuild the derived value; never edit the source to match the cache.

---

## 6. Schema scope by event

| Table | Event scoping |
|---|---|
| `events` | root |
| `announcements`, `university_allocations`, `registrations`, `challenge_categories`, `challenges`, `scoring_rules`, `solves`, `score_ledger_entries`, `submissions`, `tickets`, `check_ins`, `leaderboard_entries`, `leaderboard_exclusions`, `results_snapshots`, `audit_logs` | `event_id` directly |
| `first_bloods` | through `challenges` (unique per challenge) |
| `registration_verifications`, `registration_documents` | through `registrations` |
| `challenge_attachments`, `challenge_hints`, `hint_unlocks`, `challenge_flags`, `challenge_change_logs` | through `challenges`; `hint_unlocks` also references `users` |
| `universities`, `users`, `user_profiles`, `administrator_permissions` | global (permissions optionally event-scoped) |
| `university_allocations` | `(event_id, university_id)` unique |

A user's role is per event: the same account may be a competitor in one event and a guest in another. Queries for "is this user a competitor?" always include `event_id`.

---

## 7. Deletion and retention

| Data | Delete policy |
|---|---|
| Draft challenge, draft category without challenges | Hard delete allowed before first use |
| Published or archived challenge | No delete; `ARCHIVED` status |
| Attachment | Audited delete, refused if the challenge is available and it is the only deliverable; on event `ARCHIVED`, original attachments are removed from active storage (D-12) |
| Registration document | Deleted at event end + 14 days unless a dispute is open (D-15), recorded in audit; deletion is suspended while a dispute is open; registration record remains |
| Registration identity data | Anonymized at event end + 1 year where possible (D-15) |
| Submission attempts and check-in records | Deleted at event end + 90 days (D-15) |
| Audit logs | Retained at least event end + 1 year (D-15) |
| Results and score ledger | Kept as official records; personal identifiers anonymized when no longer needed (D-15) |
| Registration | Never deleted; status `CANCELLED`/`REJECTED`/`EXPIRED` |
| User | Never deleted; `DEACTIVATED` keeps history. Personal data erasure requests handled as documented in DATA_PROTECTION.md, not by deleting the ledger |
| Solve, ledger entry, first blood, audit log, check-in, results snapshot | Never deleted or updated |
| Leaderboard entry | Disposable; deleted and rebuilt |
| Session rows | Expired sessions are purged by the framework |

---

## 8. Audit log storage rules

- `action_code` is a dot name such as `registration.decide`, `scoring.adjust`, `event.transition`, `auth.login_failed`, `ticket.checkin`.
- `before_state` and `after_state` hold only the fields that changed, after a scrubber removes forbidden keys (`password`, `password_hash`, `flag`, `token`, `session`, `document_content`, `secret`).
- `actor_id` is nullable for system actions; the system principal name is stored in `actor_role` or `reason`.
- `ip_truncated` stores a hashed or truncated IP, not the full address.
- The application database role should not have `UPDATE` or `DELETE` on `audit_logs`, `score_ledger_entries`, `solves`, `first_bloods` in production (recommended hardening; grant only `INSERT`/`SELECT`). Application-level code already offers no such path.

---

## 9. Indexing

The indexing plan is in [DATABASE_DESIGN.md](../architecture/DATABASE_DESIGN.md) §8. Add these for the logical design:

| Table | Index | Reason |
|---|---|---|
| `users` | unique `lower(email)` | Login lookup and uniqueness |
| `registrations` | unique `(event_id, user_id)` | One application per event |
| `registrations` | unique `(event_id, university_id, registration_number_normalized)` where audience = competitor | One competitor identity per university per event |
| `challenge_flags` | `(challenge_id)` | Matching lookup; never exposed |
| `score_ledger_entries` | `(event_id, user_id, created_at)`, `(event_id, challenge_id)` | Totals, ledger view, consistency checks |
| `first_bloods` | unique `(challenge_id)` | First-blood correctness |
| `solves` | unique `(challenge_id, user_id)`, `(event_id, solved_at desc)` | Duplicate prevention and solve feed |
| `tickets` | unique `(reference)`, partial unique `(event_id, registration_id)` where status in (`ISSUED`, `VALID`, `CHECKED_IN`) | Fast validation; one active ticket |
| `check_ins` | partial unique `(ticket_id)` where outcome = `SUCCESS` | Single use |
| `login_attempts` | `(identifier_hash, created_at desc)`, `(ip_hash, created_at desc)` | Durable rate limiting |

---

## 10. Migrations and operations

- Migrations are versioned, reviewed and run forward only in production. A data migration that rewrites history is forbidden; corrections use ledger entries.
- Schema changes that add a `NOT NULL` column to a large historical table follow a two-step deploy (nullable → backfill → constraint) only if the table is large. Not a concern for the first event, but the rule prevents surprises later.
- Backups: point-in-time recovery and a pre-event logical export; a restore test is required before the first event ([DATA_PROTECTION.md](../security/DATA_PROTECTION.md)).
- Restoring a database must not resurrect revoked tickets or checked-in state without a deliberate, documented decision, because local check-in records may already exist.

---

## Related documents

- [Conceptual database design](../architecture/DATABASE_DESIGN.md)
- [Entity relationships](ENTITY_RELATIONSHIPS.md)
- [Data dictionary](DATA_DICTIONARY.md)
- [Data integrity rules](DATA_INTEGRITY_RULES.md)
- [ADR-004 Database design](../decisions/ADR-004-DATABASE-DESIGN.md)
