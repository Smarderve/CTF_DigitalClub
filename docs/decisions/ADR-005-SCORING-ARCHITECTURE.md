# ADR-005 — Scoring Architecture

| Field | Value |
|---|---|
| ADR number | 005 |
| Title | Scoring architecture: pluggable strategies with an append-only ledger |
| Status | **Accepted** — approved by the project owner (hybrid fixed/dynamic scoring, immutable ledger, pluggable strategy design, D-03/D-10 approved on 2026-12-15) |
| Date | 2026-12-15 |
| Decision owner | Project owner |
| Related | [Scoring and first blood](../modules/SCORING_AND_FIRST_BLOOD.md), [Submission and scoring flow](../workflows/SUBMISSION_AND_SCORING_FLOW.md), [ADR-006](ADR-006-DYNAMIC-SCORING.md) |

---

## Context

Confirmed requirements:

- The platform supports fixed-value and dynamic-value challenges.
- Every point movement is recorded in a score ledger with competitor, challenge, points, cause, timestamp and scoring context.
- Administrative adjustments record the administrator, reason, previous value, correction and timestamp; history is never overwritten.
- First blood is identified accurately under concurrent correct submissions.
- Duplicate solves cannot award points twice.
- The backend computes every score; the client never supplies points, score or rank.

The dynamic scoring model is approved as D-03: hybrid fixed and logarithmic dynamic scoring with frozen awards (formula in [ADR-006](ADR-006-DYNAMIC-SCORING.md)).

## Options considered

| Option | Description | Verdict |
|---|---|---|
| **A. Pluggable strategy + append-only ledger (chosen)** | A `ScoreStrategy` interface selected by `ScoringRule.strategy_key`; each solve writes an immutable ledger entry; projection derived from the ledger | Chosen |
| B. Hard-coded formula in the submission service | One function inside `submissions` | Rejected: formula change requires changing the critical write path; the strategy registry keeps scoring rules separate from the submission pipeline |
| C. Mutable score column per competitor + audit log | Total updated in place, history only in audit | Rejected: history not reconstructable as a ledger; corrections overwrite values |
| D. Event-sourced full scoring engine | Every scoring event as a domain event, projections rebuilt from event stream | Overengineered for the scale; the ledger already provides the needed history |
| E. Compute points on read from solve counts | Store solves only; calculate each competitor's total from current values | Rejected: retroactive silently changes earned points, can diverge from what the competitor was told, and makes dispute resolution and audit harder |

## Decision

Adopt **Option A**:

1. **Pluggable scoring strategy.** `ScoreStrategy.calculate(base_points, params, solve_count_before) -> int`, selected by `scoring_rules.strategy_key`. The first-release strategies are `fixed` and `logarithmic_decay` (D-03); other strategy keys are not enabled without a new owner decision. Parameters are validated by the strategy at configuration time and stored as JSON on `scoring_rules` (event default or per-challenge override). `fixed` is the default strategy.
2. **Single calculation point.** `scoring.calculate_challenge_value()` is the only function that computes points. `submissions` never contains scoring logic.
3. **Append-only ledger.** Every point movement is a `score_ledger_entries` row (`entry_type`, `points_delta`, `cause`, `reason`, `actor`, `previous_entry_id`, `scoring_context`, `created_at`). No update or delete path.
4. **Solve award atomicity.** `scoring.record_valid_solve()` creates the `Solve`, writes the award ledger entry and claims first blood in the caller's submission transaction. `scoring` does not import `leaderboard`; the caller (`submissions` for solves; the administration adjustment workflow for corrections) calls `leaderboard.refresh_entry()` in the same transaction. The hint-cost path is designed but **not enabled** in the first release because hints are free (D-06). First blood is guaranteed by the partial unique index on active `first_bloods(challenge_id)`; the optional challenge row lock is taken by `submissions` through `challenges.lock_for_submission()`. See [MODULE_DEPENDENCIES.md](../architecture/MODULE_DEPENDENCIES.md) §2.1.
5. **First blood.** Conditional claim inside the solve transaction plus a partial unique index on active `first_bloods(challenge_id)`. Voiding keeps history and promotes with a new row.
6. **Corrections.** New ledger entries with a mandatory reason and `previous_entry_id`; self-adjustment forbidden; a second authorised approval is required for adjustments exceeding 10% of the current leader's score and for any adjustment after `RESULTS_PUBLISHED` (D-10); the requester cannot approve their own request; no edit of prior rows. Corrections after `RESULTS_PUBLISHED` require reopening.
7. **Projection.** `leaderboard_entries` is derived and rebuildable from the ledger, solves and first blood. The ledger wins if they disagree; a consistency check runs before results publication.
8. **Frozen awards (D-03).** The awarded value at the moment of the solve is recorded in the ledger entry with the scoring context. Fixed challenges use a constant value; dynamic challenges use the deterministic logarithmic decay in [ADR-006](ADR-006-DYNAMIC-SCORING.md). Exceptional retroactive recomputation is done only with new, audited `RULE_REVALUATION` entries, never by mutating existing rows.

## Rationale

- The pluggable rule registry keeps the formula a configuration and strategy change, not a rewrite of the submission pipeline.
- The ledger answers "why does this competitor have this score?" with a complete chain and makes administrative corrections transparent.
- First-blood correctness and duplicate prevention belong in the same transaction as the solve; a strategy abstraction does not move them out of the transaction.
- A projection keeps leaderboard reads cheap while remaining disposable.

## Consequences

- Positive: formula can be changed or tuned per event; full audit history; deterministic rebuild; clear separation between `submissions` (validity), `scoring` (value and history) and `leaderboard` (ranking).
- Negative: two representations (ledger + projection) must be kept in sync; the synchronous refresh in the transaction adds a small write cost; consistency checks are mandatory before publication.
- Neutral: the ledger is append-only and grows with solves and corrections, which is small at event scale.

## Security implications

- Client-supplied `points`, `score`, `rank`, `solved` and `first_blood` fields are rejected at the input boundary; the server computes everything.
- The ledger and solves are append-only; the production database role should lack `UPDATE`/`DELETE` on them.
- Administrative adjustments are permission-checked (`scoring.adjust`), self-action forbidden, reason mandatory and audited; the previous total is read from the ledger, never from the request.
- `scoring_context` records the rule used, so a dispute can be resolved from the record.
- Flags never enter scoring; the scoring service receives only an already-validated solve.

## Alternatives rejected

- **B (hard-coded formula):** couples the critical write path to one formula and loses the strategy registry.
- **C (mutable score):** loses history and fails the audit requirement.
- **D (event-sourced engine):** unnecessary complexity; the ledger covers the need.
- **E (read-time computation):** retroactive changes without a trace; inconsistent with the confirmed ledger requirement.

## Approval status

- Hybrid scoring, the ledger, first blood and the pluggable strategy design are **accepted**.
- D-03 is accepted; the formula is defined in [ADR-006](ADR-006-DYNAMIC-SCORING.md). Only `fixed` and `logarithmic_decay` are enabled in the first release.
- D-06 is accepted: hints are free in the first release, so no hint ledger entry is written.
- D-04 (tie-break, accepted) affects ranking only, not this architecture.

---

## Related documents

- [Scoring and first blood](../modules/SCORING_AND_FIRST_BLOOD.md)
- [Submission and scoring flow](../workflows/SUBMISSION_AND_SCORING_FLOW.md)
- [ADR-006 Dynamic scoring](ADR-006-DYNAMIC-SCORING.md)
- [Data integrity rules](../database/DATA_INTEGRITY_RULES.md) §6
- [Decision register](../planning/DECISION_REGISTER.md)
