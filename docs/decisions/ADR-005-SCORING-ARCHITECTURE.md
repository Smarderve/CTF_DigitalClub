# ADR-005 — Scoring Architecture

| Field | Value |
|---|---|
| ADR number | 005 |
| Title | Scoring architecture: pluggable strategies with an append-only ledger |
| Status | **Accepted** for the confirmed requirements (hybrid fixed/dynamic, immutable history, backend calculation); **Proposed** for the pluggable strategy design |
| Date | 2026-12-15 |
| Decision owner | Project owner for requirements; technical design proposed |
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

The exact dynamic formula is not approved (D-03). The architecture must not hard-code one formula.

## Options considered

| Option | Description | Verdict |
|---|---|---|
| **A. Pluggable strategy + append-only ledger (chosen)** | A `ScoreStrategy` interface selected by `ScoringRule.strategy_key`; each solve writes an immutable ledger entry; projection derived from the ledger | Chosen |
| B. Hard-coded formula in the submission service | One function inside `submissions` | Rejected: formula change requires changing the critical write path; D-03 is undecided |
| C. Mutable score column per competitor + audit log | Total updated in place, history only in audit | Rejected: history not reconstructable as a ledger; corrections overwrite values |
| D. Event-sourced full scoring engine | Every scoring event as a domain event, projections rebuilt from event stream | Overengineered for the scale; the ledger already provides the needed history |
| E. Compute points on read from solve counts | Store solves only; calculate each competitor's total from current values | Rejected: retroactive silently changes earned points, can diverge from what the competitor was told, and makes dispute resolution and audit harder |

## Decision

Adopt **Option A**:

1. **Pluggable scoring strategy.** `ScoreStrategy.calculate(base_points, params, solve_count_before) -> int`, selected by `scoring_rules.strategy_key` (`fixed`, `linear_decay`, `logarithmic_decay`, `exponential_decay`, ...). Parameters are validated by the strategy at configuration time and stored as JSON on `scoring_rules` (event default or per-challenge override). `fixed` is the default strategy; dynamic strategies are enabled only after D-03 is approved.
2. **Single calculation point.** `scoring.calculate_challenge_value()` is the only function that computes points. `submissions` never contains scoring logic.
3. **Append-only ledger.** Every point movement is a `score_ledger_entries` row (`entry_type`, `points_delta`, `cause`, `reason`, `actor`, `previous_entry_id`, `scoring_context`, `created_at`). No update or delete path.
4. **Solve award atomicity.** `scoring.record_valid_solve()` creates the `Solve`, writes the award ledger entry and claims first blood in the caller's submission transaction. `scoring` does not import `leaderboard`; the caller (`submissions` for solves, the adjustment workflow for corrections, `challenges` for hint costs) calls `leaderboard.refresh_entry()` in the same transaction. First blood is guaranteed by the partial unique index on active `first_bloods(challenge_id)`; the optional challenge row lock is taken by `submissions` through `challenges.lock_for_submission()`. See [MODULE_DEPENDENCIES.md](../architecture/MODULE_DEPENDENCIES.md) §2.1.
5. **First blood.** Conditional claim inside the solve transaction plus a partial unique index on active `first_bloods(challenge_id)`. Voiding keeps history and promotes with a new row.
6. **Corrections.** New ledger entries with a mandatory reason and `previous_entry_id`; self-adjustment forbidden; two-person approval above a configured threshold (proposed); no edit of prior rows. Corrections after `RESULTS_PUBLISHED` require reopening.
7. **Projection.** `leaderboard_entries` is derived and rebuildable from the ledger, solves and first blood. The ledger wins if they disagree; a consistency check runs before results publication.
8. **Freeze-at-solve-time default.** The value at the moment of the solve is recorded in the ledger entry. If D-03 later requires retroactive recomputation, it is done with new `RULE_REVALUATION` entries, never by mutating existing rows.

## Rationale

- D-03 is open, so the choice of formula must be a configuration change, not a rewrite of the submission pipeline.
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

- **B (hard-coded formula):** violates the requirement that the architecture support multiple algorithms and a pending D-03.
- **C (mutable score):** loses history and fails the audit requirement.
- **D (event-sourced engine):** unnecessary complexity; the ledger covers the need.
- **E (read-time computation):** retroactive changes without a trace; inconsistent with the confirmed ledger requirement.

## Approval required

- Requirements for hybrid scoring, ledger and first blood are confirmed.
- The pluggable rule registry is a **proposed** technical design (no owner action needed if accepted).
- **D-03** must be confirmed before any dynamic strategy is enabled: formula, parameters, and the retroactive question ([ADR-006](ADR-006-DYNAMIC-SCORING.md)).
- **D-04** (tie-break) affects ranking only, not this architecture.

---

## Related documents

- [Scoring and first blood](../modules/SCORING_AND_FIRST_BLOOD.md)
- [Submission and scoring flow](../workflows/SUBMISSION_AND_SCORING_FLOW.md)
- [ADR-006 Dynamic scoring](ADR-006-DYNAMIC-SCORING.md)
- [Data integrity rules](../database/DATA_INTEGRITY_RULES.md) §6
- [Decision register](../planning/DECISION_REGISTER.md)
