# Scoring and First Blood — KIUT Cyber CTF

Owns: scoring policy, the append-only score ledger, administrative corrections, and first-blood assignment.

**D-03 is accepted (2026-12-15): hybrid fixed and logarithmic dynamic scoring, with frozen awards.** This document is the authoritative scoring specification. The formula is also recorded in [ADR-006](../decisions/ADR-006-DYNAMIC-SCORING.md) and [DECISION_REGISTER.md](../planning/DECISION_REGISTER.md) D-03.

---

## 1. Two scoring modes

| Mode | Behaviour | Status |
|---|---|---|
| **Fixed** | The challenge keeps the point value configured by the administrator for the whole event. | Accepted (D-03) |
| **Dynamic** | The value changes with solve activity by deterministic logarithmic decay between `initial_points` and `minimum_points`. | Accepted (D-03) |

A competition may mix both: each challenge has its own scoring mode.

## 2. Fixed scoring

- The value is set when the challenge is created or edited.
- It is stored in the ledger entry at solve time, so a later change to the challenge value never rewrites history.
- Changing a challenge's fixed value mid-event is allowed only with an audit entry, and it affects future solves only. Correcting an earlier award is a separate ledger correction.

## 3. Dynamic scoring — accepted formula (D-03)

The classic CTF behaviour: a challenge is worth more when few people have solved it.

### Parameters

| Parameter | Meaning | Bounds |
|---|---|---|
| `initial_points` | Value awarded to the first solver (challenge `base_points`) | integer > 0 |
| `minimum_points` | Floor value | integer, 0 ≤ `minimum_points` ≤ `initial_points` |
| `solve_count_before` | Number of valid, non-voided solves for the challenge **before** this solve | integer ≥ 0 |
| `decay_span` | Number of solves at which the value reaches `minimum_points` | integer ≥ 1 |

### Formula

```text
if solve_count_before = 0:
    value = initial_points
elif solve_count_before >= decay_span:
    value = minimum_points
else:
    value = initial_points - (initial_points - minimum_points)
            * ln(1 + solve_count_before) / ln(1 + decay_span)

awarded_points = max(minimum_points, min(initial_points, round_half_up(value)))
```

Rules:

1. `ln` is the natural logarithm. Evaluate with fixed-precision `Decimal` arithmetic (28 significant digits) and round half-up to the nearest integer. The result is deterministic on every server.
2. The value is monotone non-increasing. The first solver receives `initial_points`; from the `decay_span`-th solver onward the value is `minimum_points`.
3. Parameters are validated at configuration time; invalid configurations are refused.
4. The challenge's displayed current value uses the same function for the next solve. The frontend never estimates it; the server returns it.
5. The parameters and minimum values are published in the event rules before registration opens. Any rule change affects future solves only.
6. Each solve stores `strategy_key = logarithmic_decay`, `initial_points`, `minimum_points`, `decay_span`, `solve_count_before`, the computed value and the rule version in `scoring_context`.
7. Retroactive revaluation is not the default. Any exceptional retroactive change creates a separate, auditable `RULE_REVALUATION` ledger entry; existing entries are never edited or deleted.
8. Unit tests cover `solve_count_before = 0`, `1`, `decay_span - 1`, `decay_span`, `decay_span + 1`, `minimum_points = initial_points`, `decay_span = 1`, rounding boundaries and invalid parameters. The score-ledger consistency check runs before results publication.
9. Transaction and concurrency: the solve, ledger entry, first blood and leaderboard refresh occur in one transaction; duplicate solves are stopped by the unique constraint `(challenge_id, user_id)`; an optional challenge row lock is taken by `submissions` through `challenges.lock_for_submission()`.

### Hints and bonus entries

Hints are free in the first release (D-06); no `HINT` ledger entry is written. The ledger schema keeps the `HINT` cause for a future approved cost model, but that path is disabled.

## 4. The score ledger

Every point movement is an entry. Nothing else changes a competitor's total.

| Field | Purpose |
|---|---|
| `event`, `user` | Whose score |
| `challenge` | Nullable for event-level adjustments |
| `entry_type` | `SOLVE`, `ADJUSTMENT`, `PENALTY`, `BONUS`, `REVERSAL`, `RULE_REVALUATION` |
| `points_delta` | Positive or negative |
| `cause` | `SOLVE`, `ADMIN_CORRECTION`, `RULE_REVALUATION` (the `HINT` cause exists in the schema but is not used in the first release because hints are free, D-06) |
| `reason` | Required for administrative entries |
| `actor` | Administrator, or null for system |
| `previous_entry` | Set for corrections, forming a chain |
| `created_at` | Server time |
| `scoring_context` | Snapshot of the rule that applied (mode, base value, count at the time) |

### Rules

1. **Append-only.** No update or delete path exists in the application.
2. **A correction is a new entry.** To undo 100 points, add `-100` with a reason.
3. **No deletion of a solve for a normal correction.** The solve remains; the score is corrected.
4. **Total score is derived.** Sum the entries. A cached total may exist, but the ledger is the authority.
5. **Recomputable.** A consistency check must be able to rebuild every total from the ledger and confirm it matches the leaderboard.

```mermaid
flowchart LR
    S[Solve recorded] --> L1[Ledger: +250 SOLVE]
    A[Administrator correction<br/>reason: broken challenge] --> L2[Ledger: -250 ADJUSTMENT]
    B[First-blood bonus] --> L3[Ledger: +50 BONUS]
    L1 --> T[Total = sum of entries]
    L2 --> T
    L3 --> T
```

## 5. Administrative corrections

```mermaid
sequenceDiagram
    participant A as Scorekeeper
    participant API as API
    participant S as Scoring service
    participant DB as PostgreSQL
    A->>API: POST /admin/scoring/adjustments<br/>competitor, challenge, amount, type, reason
    API->>API: permission scoring.adjust
    API->>S: correct_score(actor, target, amount, reason)
    S->>S: validate: reason present, amount non-zero, target exists
    S->>DB: BEGIN
    S->>DB: read current total from ledger
    S->>DB: insert ADJUSTMENT entry with previous_entry link
    S->>DB: insert audit entry
    S->>DB: COMMIT
    S-->>API: new total
    API-->>A: correction applied, new total
```

Requirements:

- The reason is mandatory and stored verbatim.
- Self-correction is forbidden: an administrator cannot adjust their own score.
- A second authorised approval is required for adjustments exceeding 10% of the current leader's score and for any adjustment made after results have been published (D-10). The requester cannot approve their own request.
- The adjustment requires a reason and an audit record.
- Corrections never edit the original entry.
- Corrections are reversible by another correction, not by deletion.
- The affected competitor can see their own corrected history, so a correction is never silent.

### Common correction scenarios

| Scenario | Correct approach |
|---|---|
| A challenge was broken and its solves are invalid | A `REVERSAL` entry per affected solve, with one reason |
| A competitor solved with leaked flags | A `PENALTY` or `REVERSAL` entry plus a leaderboard visibility decision |
| Duplicate award due to a bug | A `REVERSAL` of the duplicate amount |
| Manual bonus for an event contribution | A `BONUS` entry with reason |
| Points changed after the event started | Future solves use the new value; earlier awards stand unless separately corrected |

## 6. First blood

The first valid solve of a challenge.

```mermaid
sequenceDiagram
    participant A as Submission A
    participant B as Submission B
    participant DB as PostgreSQL
    A->>DB: BEGIN, lock challenge
    B->>DB: BEGIN, wait on challenge lock
    A->>DB: INSERT Solve
    A->>DB: UPDATE first_blood SET user=A<br/>WHERE challenge=C AND user IS NULL
    DB-->>A: 1 row updated
    A->>DB: COMMIT
    B->>DB: acquire lock
    B->>DB: INSERT Solve
    B->>DB: UPDATE first_blood SET user=B<br/>WHERE challenge=C AND user IS NULL
    DB-->>B: 0 rows updated
    B->>DB: COMMIT
```

Requirements:

1. **Exactly one first blood per challenge**, enforced by a unique constraint.
2. Assignment happens inside the solve transaction, with a conditional write.
3. "First" means first to be committed as a valid solve, not first to press submit. Two requests a millisecond apart resolve to exactly one winner by the database, and that result is final.
4. If the organisers decide that a challenge's first blood is void (for example, a leaked flag), the record is corrected with an audited action that promotes the next valid solve. The original claim is retained in history.
5. First blood is visible to competitors and guests where public display is enabled (D-13).
6. An optional first-blood bonus is a separate ledger entry.

Do not implement first blood with a read-then-write check in application code. Two workers can both read `NULL`.

## 7. Recalculation and consistency

A consistency check runs:
- on demand from the administration panel,
- before results publication,
- after any bulk correction.

Checks:

| Check | Expected |
|---|---|
| Sum of ledger per competitor | Equals the cached total |
| Solve count per competitor | Equals the count of `SOLVE` ledger entries not fully reversed |
| One first blood per challenge | Holds |
| No solve without a ledger entry | Holds |
| No duplicate solve for (challenge, user) | Holds |
| No ledger entry after the event was archived | Holds |

A failing check blocks results publication until it is resolved or explicitly overridden with an audit reason.

## 8. What the frontend may do

| Allowed | Forbidden |
|---|---|
| Display the total and per-challenge value returned by the API | Compute points from a formula |
| Show the breakdown returned by the server | Estimate a dynamic value from solve counts |
| Optically update after a response | Assume a solve is worth a value before the server confirms |

## 9. Freeze and results

- During `FROZEN`, solves are recorded and scored, but public standings stop updating.
- At `CLOSED`, submissions stop. The ledger is final unless corrected with audit.
- At `RESULTS_PUBLISHED`, a snapshot is created. It is immutable; a later correction requires a new snapshot.

## Accepted decisions

| ID | Topic | Status |
|---|---|---|
| D-03 | Fixed + logarithmic dynamic scoring with frozen awards; `RULE_REVALUATION` for exceptional retroactive change | Accepted |
| D-04 | Ranking: total points → number of solves → earlier time the final total was reached | Accepted |
| D-06 | Free hints with configurable access limits; no point deduction in the first release | Accepted |
| D-10 | Second approval for adjustments over 10% of the current leader's score and after publication | Accepted |

No open decision applies to this module.

## Related documents

- [Submission and flag validation](SUBMISSION_AND_FLAG_VALIDATION.md)
- [Leaderboard](LEADERBOARD.md)
- [Database design](../architecture/DATABASE_DESIGN.md)
- [Requirements](../product/REQUIREMENTS.md) — FR-SCORE-01 to FR-SCORE-08
