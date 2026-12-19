# ADR-004 — Database Design Strategy

| Field | Value |
|---|---|
| ADR number | 004 |
| Title | Database design strategy |
| Status | **Accepted** — PostgreSQL as the single authoritative datastore (confirmed) and the detailed logical design (approved as the baseline) |
| Date | 2026-12-15 |
| Decision owner | Project owner |
| Related | [Database architecture](../database/DATABASE_ARCHITECTURE.md), [Entity relationships](../database/ENTITY_RELATIONSHIPS.md), [Data dictionary](../database/DATA_DICTIONARY.md), [Data integrity rules](../database/DATA_INTEGRITY_RULES.md) |

---

## Context

The platform must guarantee competition integrity under concurrency: no over-allocation of university quotas, no duplicate solve or double points, exactly one first blood, single-use check-in, an auditable score history, and results that can be reproduced from the ledger. The confirmed database is PostgreSQL. No schema exists yet.

## Options considered

| Design question | Options | Choice |
|---|---|---|
| Store | PostgreSQL vs adding another database | PostgreSQL only. No second store; Redis (if added) holds only derived or short-lived data |
| Primary keys | Sequential integers vs UUIDs | `bigint` internal identity + opaque public references where enumeration matters (ticket reference, slug). Avoids exposing sequential ids for sensitive resources without the storage/index cost of UUID every table |
| Ledger model | Mutable balance column vs append-only ledger | Append-only ledger is the authority; total is derived by sum. A cached total/projection may exist but is rebuildable |
| Slot reservation | Separate reservation table vs registration status + allocation counter | Registration holding status + allocation counter updated by a conditional statement; no separate table (avoids dual source of truth) |
| Adjustment history | Separate history table vs ledger entries | Ledger entries with `previous_entry_id`; optional 1:1 `score_adjustments` workflow record; a parallel history table is rejected as duplication |
| Allocation history | Separate history table vs audit log | Audit log (`allocation.update` with before/after) — no separate `allocation_history` table |
| Enum storage | PostgreSQL enum type vs text + check constraint | Text/`TextChoices` + check constraint (simpler migrations, consistent with Django) |
| Concurrency | Serializable isolation vs read-modify-write vs explicit locks/conditional updates | Default `READ COMMITTED` + conditional atomic `UPDATE` or `SELECT ... FOR UPDATE` on contention rows; unique/check constraints as backstop |
| Historical data deletion | Hard delete vs status + restrictions | No hard delete of competition records; statuses (`CANCELLED`, `ARCHIVED`, `DEACTIVATED`); `ON DELETE RESTRICT` |

## Decision

Adopt the **logical design in [docs/database/](../database/DATABASE_ARCHITECTURE.md)**:

1. One PostgreSQL database; PostgreSQL is the only authority.
2. Table ownership by Django application as listed in [DATABASE_ARCHITECTURE.md](../database/DATABASE_ARCHITECTURE.md) §3.
3. Separate tables: `challenge_flags` (flags isolated), `first_bloods` (one active per challenge), `score_ledger_entries` (append-only), `university_allocations` (counters), `leaderboard_entries` (derived), `results_snapshots` (immutable), `audit_logs` (append-only).
4. Database-level guarantees: unique `(challenge_id, user_id)` on solves; partial unique on active first bloods per challenge; unique `(event_id, user_id)` on registrations; unique competitor registration number per `(event, university)`; partial unique on active tickets per registration; partial unique on successful check-ins per ticket; check constraints for limits and counters (`reserved <= limit`, `reserved >= 0`); check constraints for canonical state values.
5. Concurrency: conditional `UPDATE` statements for slot reservation and check-in; transaction + row lock/unique constraint for solve and first blood; row lock for allocation limit changes and decisions.
6. Historical tables are append-only; derived tables are rebuildable; reconciliation commands detect drift.
7. Personal data minimization: registration snapshots; document metadata separated from document bytes; no secrets in audit JSON.

## Rationale

- **Correctness under concurrency** is the deciding factor. Conditional updates and unique constraints work under PostgreSQL's default isolation and need no distributed coordination.
- **Auditability**: append-only ledger + audit log make corrections transparent and results reproducible.
- **Simplicity**: no event sourcing framework, no second database, no CQRS layer. The ledger and a small projection are enough.
- **Fit with Django**: standard tables, constraints expressed in migrations, `transaction.atomic()` and `select_for_update()`.

## Consequences

- Positive: strong integrity guarantees, simple mental model, easy backup/restore, results recomputable from the ledger.
- Negative: application code must maintain the allocation counter transactionally and the reconciliation check must be run to detect bugs; append-only tables grow over time (not a concern for event scale).
- Neutral: the projection refresh is synchronous inside the scoring transaction for the first release; it can be made asynchronous later with a bounded-staleness guarantee.

## Security implications

- Data-level controls (constraints, restricted delete, no update path for ledger/audit) are the last line of defence against application bugs.
- Recommended production hardening: the application database role has only `INSERT`/`SELECT` on `audit_logs`, `score_ledger_entries`, `solves`, `first_bloods`.
- Secrets (password hashes, flag values, tokens) have no public read path; token values are stored hashed; flag values are isolated in their own table.
- Backups must be access-restricted and encrypted, and restore procedures must account for ticket check-in state ([DATA_PROTECTION.md](../security/DATA_PROTECTION.md)).

## Alternatives rejected

- **Separate `slot_reservations` table:** duplicates the hold represented by registration status and the allocation counter; creates a second thing to reconcile on every transition.
- **Mutable balance column as authority:** loses history and is prone to drift; the ledger is authoritative and the projection is disposable.
- **A second database or search index:** no justified need for the event scale.
- **UUID primary keys on every table:** no benefit for most tables; opaque public references cover enumeration-sensitive resources.
- **Relying on `SERIALIZABLE` isolation only:** more retries and abort handling for no extra guarantee beyond the targeted locks and constraints.

## Approval status

PostgreSQL and the detailed logical design in [docs/database/](../database/DATABASE_ARCHITECTURE.md) are **accepted** as the baseline. The data decisions that shaped it are accepted: D-05 (reduced fields and conditional documents), D-07 (72-hour expiry and slot release), D-10 (permission codes and role bundles), D-12 (attachment removal at `ARCHIVED`), D-13 (public-listing opt-out) and D-15 (retention periods). Any structural change found during implementation must update this ADR and the database documents together.

---

## Related documents

- [Database architecture](../database/DATABASE_ARCHITECTURE.md)
- [Entity relationships](../database/ENTITY_RELATIONSHIPS.md)
- [Data dictionary](../database/DATA_DICTIONARY.md)
- [Data integrity rules](../database/DATA_INTEGRITY_RULES.md)
- [Decision register](../planning/DECISION_REGISTER.md)
