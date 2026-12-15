# Scoring and First Blood — KIUT Cyber CTF

Owns: scoring policy, the append-only score ledger, administrative corrections, and first-blood assignment.

**The dynamic scoring formula is not approved (D-03).** This document describes the options and their trade-offs. It does not choose one.

---

## 1. Two scoring modes

| Mode | Behaviour | Status |
|---|---|---|
| **Fixed** | The challenge keeps the point value configured by the administrator for the whole event. | Confirmed requirement |
| **Dynamic** | The value changes with solve activity according to configured rules. | Confirmed requirement, formula open |

A competition may mix both: each challenge has its own scoring mode.

## 2. Fixed scoring

- The value is set when the challenge is created or edited.
- It is stored in the ledger entry at solve time, so a later change to the challenge value never rewrites history.
- Changing a challenge's fixed value mid-event is allowed only with an audit entry, and it affects future solves only. Correcting an earlier award is a separate ledger correction.

## 3. Dynamic scoring — options

The classic CTF behaviour: a challenge is worth more when few people have solved it. The exact shape is not approved.

### Option 1 — Linear decay with a floor

```text
points = max(min_points, base_points - decay * solve_count)
```

| Advantages | Disadvantages |
|---|---|
| Trivial to explain and implement | Solve order dominates; late solvers can earn very little |
| Predictable for competitors | Sensitive to the chosen decay; hard to tune |
| | Large, easy challenges can become nearly worthless |

### Option 2 — Exponential decay with a floor

```text
points = max(min_points, round(base_points * decay_rate ^ solve_count))
```

| Advantages | Disadvantages |
|---|---|
| Rewards early solves, which is the usual expectation | The decay rate is opaque to competitors |
| Values settle smoothly at a floor | Very sensitive to `decay_rate`; a small change alters the whole board |
| Common in established platforms | Late solvers can feel unfairly punished |

### Option 3 — Formula based on total competitors (logarithmic)

```text
points = max(min_points, round(weight * log2(max(1, solver_threshold / solve_count)) + floor_points))
```

| Advantages | Disadvantages |
|---|---|
| Scales with event size rather than absolute numbers | Harder to explain |
| Used by well-known platforms | Needs tuning per event |
| | Needs a defensible value for the threshold |

### Option 4 — Fixed value with first-blood and early-solve bonuses

Keep the base value fixed, and award separate ledger bonuses for first blood or for the first N solvers.

| Advantages | Disadvantages |
|---|---|
| Fully predictable; no formula tuning | Does not create the classic "value drops as more solve" effect |
| Bonuses are visible ledger entries, easy to audit | Requires bonus configuration, which is more administrative work |
| Easy to explain to participants | More entries per solve |

### Recommendation

There is one consolidated recommendation for D-03 in [ADR-006](../decisions/ADR-006-DYNAMIC-SCORING.md): **Option 3, CTFd-style logarithmic decay with published parameters, and freeze the value at solve time**. Option 4 (fixed value with visible bonuses) is the simplest fallback. The earlier two recommendations (the decision register's logarithmic option and this document's earlier Option 4/Option 2 note) are superseded by ADR-006. The choice is still **not approved**.

Either way, the choice must be published in the rules before registration opens, because competitors plan effort around it.

**What must be confirmed by the project owner:** D-03 — which formula, its parameters, and whether values are recomputed retroactively when the solver count changes.

### The retroactive question

Some platforms recompute every solve's value as the count grows, so the total is as if values were assigned at closing time. Others freeze each award when it happens.

| Approach | Effect | Ledger implication |
|---|---|---|
| Freeze at solve time | Early solvers keep a high value; totals never change retroactively | One entry per solve, immutable |
| Recompute at close | Every solve moves toward the final value; totals change over time | Either recomputation entries (noisy) or computed display values with a frozen award at close |

**Freeze at solve time** is simpler and auditable; it is the recommended default unless the organisers insist on the other model. The recomputation model must never mutate existing ledger rows.

## 4. The score ledger

Every point movement is an entry. Nothing else changes a competitor's total.

| Field | Purpose |
|---|---|
| `event`, `user` | Whose score |
| `challenge` | Nullable for event-level adjustments |
| `entry_type` | `SOLVE`, `ADJUSTMENT`, `PENALTY`, `BONUS`, `REVERSAL` |
| `points_delta` | Positive or negative |
| `cause` | `SOLVE`, `ADMIN_CORRECTION`, `RULE_REVALUATION`, `HINT`, `FIRST_BLOOD_BONUS` |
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
- Above a configured threshold, a second administrator must approve. This two-person rule is a proposal; the threshold is configuration.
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

## Open decisions

| ID | Topic |
|---|---|
| D-03 | Dynamic scoring formula, parameters, and the retroactive question |
| D-04 | Tie-breaking rules |
| D-06 | Whether hints cost points |

## Related documents

- [Submission and flag validation](SUBMISSION_AND_FLAG_VALIDATION.md)
- [Leaderboard](LEADERBOARD.md)
- [Database design](../architecture/DATABASE_DESIGN.md)
- [Requirements](../product/REQUIREMENTS.md) — FR-SCORE-01 to FR-SCORE-08
