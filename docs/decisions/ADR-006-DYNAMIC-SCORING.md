# ADR-006 — Dynamic Scoring Formula

| Field | Value |
|---|---|
| ADR number | 006 |
| Title | Dynamic scoring formula, parameters and retroactive policy |
| Status | **Accepted** — approved by the project owner as decision **D-03** on 2026-12-15 |
| Date | 2026-12-15 |
| Decision owner | Project owner |
| Related | [Scoring and first blood](../modules/SCORING_AND_FIRST_BLOOD.md), [ADR-005](ADR-005-SCORING-ARCHITECTURE.md), [Decision register](../planning/DECISION_REGISTER.md) D-03 |

---

## Context

Dynamic scoring is a confirmed requirement: a challenge's value may decrease as more competitors solve it.

### History of an earlier formula conflict

Earlier Task 01/02 drafts contained two different non-approved recommendations (CTFd-style logarithmic decay in the decision register; fixed-plus-bonuses or exponential decay in the scoring module) and a quadratic "CTFd-style" expression in an earlier revision of this ADR. Those recommendations are superseded. D-03 was approved on 2026-12-15 as **hybrid fixed and logarithmic dynamic scoring with frozen awards**; because the quadratic expression was not a logarithmic model, this ADR defines one deterministic logarithmic formula and its parameters.

## Decision

**Accepted model: fixed challenges plus logarithmic-decay dynamic challenges with awards frozen at solve time.**

### Fixed challenges

`value = base_points` for the whole event. The configured value is stored in the ledger entry at solve time, so a later change never rewrites history.

### Dynamic challenges — deterministic logarithmic decay

For a new valid solve, let:

| Parameter | Meaning | Bounds |
|---|---|---|
| `initial_points` | Value awarded to the first solver (challenge `base_points`) | integer > 0 |
| `minimum_points` | Floor value (challenge `minimum_points`) | integer, 0 ≤ `minimum_points` ≤ `initial_points` |
| `solve_count_before` | Number of valid, non-voided solves for the challenge **before** this solve | integer ≥ 0 |
| `decay_span` | Number of solves at which the value reaches `minimum_points` | integer ≥ 1 |

Formula:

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

- `ln` is the natural logarithm. Evaluate with fixed-precision `Decimal` arithmetic (28 significant digits) and round half-up to the nearest integer, so the result is deterministic on every server.
- The value is monotone non-increasing. The first solver (`solve_count_before = 0`) receives `initial_points`; from the `decay_span`-th solver onward the value is `minimum_points`.
- Parameters are validated at configuration time: `initial_points > 0`, `0 ≤ minimum_points ≤ initial_points`, `decay_span ≥ 1`. Invalid configurations are refused.
- The challenge's displayed current value is derived from the same function for the next solve. The frontend never estimates it; the server returns it.
- The formula, parameter defaults/bounds and minimum values are published in the event rules before registration opens.

### Frozen awards and history

- The awarded points and the scoring context are stored in an immutable ledger entry. `scoring_context` records `strategy_key = logarithmic_decay`, `initial_points`, `minimum_points`, `decay_span`, `solve_count_before`, the computed value and the rule identifier/version.
- Future solves never change points already awarded. Later scoring-rule changes apply to future solves only.
- Exceptional retroactive revaluation creates a separate, auditable `RULE_REVALUATION` ledger entry; it never edits or deletes an existing entry.

### Transaction and concurrency

The solve, ledger entry, first blood claim and leaderboard refresh happen in one database transaction owned by `submissions`; duplicate solves are prevented by the unique constraint on `(challenge_id, user_id)`; an optional challenge row lock is taken through `challenges.lock_for_submission()`. `scoring` receives a validated `ChallengeScoringInfo` and never reads `challenges` directly.

### Tests and integrity

- Unit tests cover `solve_count_before = 0`, `1`, `decay_span - 1`, `decay_span`, `decay_span + 1`, `minimum_points = initial_points`, `decay_span = 1`, rounding boundaries and invalid parameter rejection.
- The score-ledger consistency check rebuilds totals from the ledger and runs before results publication.

## Rationale

- **Bounded and familiar:** logarithmic decay falls quickly at first and flattens near the floor, with an explainable parameter (`decay_span`).
- **Frozen awards** keep the ledger sum equal to the displayed total at every moment, which is simpler to audit and dispute.
- **Deterministic:** the same inputs always yield the same integer on every server.

## Consequences

- Positive: one strategy implementation, configured per challenge; no change to the submission pipeline; values recorded in `scoring_context`; deterministic for a given solve count.
- Negative: authors choose `minimum_points` and `decay_span` per dynamic challenge; the formula must be explained to participants.
- Neutral: `fixed` remains the default for challenges; dynamic is per-challenge opt-in.

## Security implications

- Calculation is server-side only; the frontend displays server-returned values.
- `scoring_context` records the rule applied so a dispute can be verified.
- Changing historical values requires audited `RULE_REVALUATION` entries.
- The value is never derived from any client-supplied number.

## Alternatives rejected

- Linear decay, exponential decay, step tiers and fixed-plus-bonuses: not adopted; fixed-plus-bonuses does not provide dynamic values, the others were less predictable or harder to explain.
- Recompute-at-close retroactive model: rejected as the default because totals would change during the event and history must stay immutable.

---

## Related documents

- [Scoring and first blood](../modules/SCORING_AND_FIRST_BLOOD.md)
- [ADR-005 Scoring architecture](ADR-005-SCORING-ARCHITECTURE.md)
- [Scoring module tests](../security/SECURITY_TESTING.md) SI-10
- [Decision register](../planning/DECISION_REGISTER.md) D-03
