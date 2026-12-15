# ADR-006 — Dynamic Scoring Formula

| Field | Value |
|---|---|
| ADR number | 006 |
| Title | Dynamic scoring formula, parameters and retroactive policy |
| Status | **Pending approval** — recommendation only; decision ID **D-03** |
| Date | 2026-12-15 |
| Decision owner | Project owner |
| Related | [Scoring and first blood](../modules/SCORING_AND_FIRST_BLOOD.md), [ADR-005](ADR-005-SCORING-ARCHITECTURE.md), [Decision register](../planning/DECISION_REGISTER.md) D-03 |

---

## Context

Dynamic scoring is a confirmed requirement: a challenge's value may decrease as more competitors solve it. The exact formula, its parameters and the retroactive policy are **not approved**. The architecture supports pluggable strategies ([ADR-005](ADR-005-SCORING-ARCHITECTURE.md)); this ADR recommends the initial configuration.

### Note on a recommendation conflict in earlier documents

The Task 01 documents contain two different recommendations for D-03:

- The [decision register](../planning/DECISION_REGISTER.md) §2 suggests *CTFd-style logarithmic decay*.
- [SCORING_AND_FIRST_BLOOD.md](../modules/SCORING_AND_FIRST_BLOOD.md) §3 suggests *fixed value with bonuses* as the safest first choice, or *exponential decay* for the classic feel.

Neither is an approved decision. This ADR resolves the conflict by making **one** recommendation (below). The scoring module and the decision register are updated to point here so there is a single recommendation. The owner can still choose any option.

## Options considered

| Option | Formula (per challenge, `n` = solves before this solve) | Effect on points | Fairness notes |
|---|---|---|---|
| **1. Fixed** | `base` | Never changes | Fully predictable; no decay effect |
| **2. Linear decay** | `max(min, base - decay * n)` | Falls by a constant step per solve | Easy to explain; solve order dominates; late solvers can earn near the floor; needs careful decay |
| **3. Logarithmic decay (CTFd-style)** | `max(min, round(((min - initial) / decay²) * (n - 1)² + initial))` with `n ≥ 1` | Starts at `initial`, falls quickly at first then flattens at `min` | Familiar to CTF participants; smooth and bounded; parameters need tuning and must be published |
| **4. Exponential decay** | `max(min, round(base * rate ^ n))` | Falls multiplicatively, approaches floor | Rewards early solves strongly; `rate` is opaque and sensitive |
| **5. Step tiers** | Drops by fixed amounts at set solve counts | Piecewise constant | Trivial to explain; coarse and gameable at tier boundaries |
| **6. Fixed + bonuses** | `base` plus separate ledger entries for first blood / first N solvers | Base never changes; bonuses are visible entries | Fully predictable; no "value falls as people solve"; more configuration and entries |

## Decision (recommended, pending approval)

**Recommend Option 3 (logarithmic decay, CTFd-style) as the initial dynamic formula, with these defaults and rules:**

| Parameter | Proposed default | Bound |
|---|---|---|
| `initial_points` | challenge `base_points` | > 0 |
| `minimum_points` | challenge `minimum_points` (set by author) | ≥ 0, ≤ `initial_points` |
| `decay` | 10 per challenge (configurable) | > 0; published to competitors |
| `n` | number of valid solves before the current solve | ≥ 1; value at `n = 1` equals `initial_points` |
| Tie to solve order | Value computed at solve time from the count before the solve | — |

**Retroactive policy: freeze at solve time.** The points recorded in a competitor's ledger entry are the value at their solve. A later change in solve count does not change earlier awards. If the owner later wants final-value-at-close behaviour, it is implemented with `RULE_REVALUATION` ledger entries (audited), never by editing existing rows.

**Publication rule:** the formula, parameters and minimum values are included in the event rules before registration opens, so competitors can plan effort.

The recommendation is **not approved**. D-03 remains `Open`.

## Rationale

- **Familiar and bounded.** Logarithmic decay gives the classic "value drops as the challenge is solved" feel with a guaranteed floor, and is the pattern used by well-known CTF platforms.
- **Not too punishing late.** Unlike exponential decay, the curve flattens; late solvers still earn a meaningful value near the floor.
- **Needs fewer parameters than exponential.** `decay` and `minimum_points` are easy to publish and explain.
- **Freeze at solve time** keeps history immutable and makes the leaderboard at every moment equal to the ledger sum, which is simpler to audit and dispute.
- **Fallback:** if the organisers want maximum predictability for the first event, Option 6 (fixed + visible bonuses) is the simplest alternative and is supported by the same ledger.

## Consequences

- Positive: one strategy registry entry plus a configuration row; no code change to the submission pipeline; values recorded in `scoring_context`; deterministic for a given solve count.
- Negative: a dynamic challenge needs an author-chosen `minimum_points`; if the decay parameter is poor, values can fall too fast or too slowly; the formula must be explained to participants.
- Neutral: `fixed` remains the default for challenges; dynamic is per-challenge opt-in.

## Security implications

- Formula calculation is server-side only; the frontend displays server-returned values and never estimates them.
- `scoring_context` stores the rule applied (mode, value before, solve count) so a recalculation or dispute can be verified.
- A formula change affects future solves only by default; changing historical values requires audited `RULE_REVALUATION` entries.
- The value is never derived from any client-supplied number.

## Alternatives rejected (for the initial recommendation)

- **Option 4 (exponential):** too sensitive to the rate parameter; less predictable for a first event.
- **Option 2 (linear):** workable, but the constant step either collapses values quickly or barely moves; logarithmic is smoother.
- **Option 5 (step tiers):** coarse and gameable at thresholds.
- **Option 6 (fixed + bonuses):** valid fallback, but does not produce the dynamic-value behaviour the requirement describes.
- **Recompute-at-close retroactive model:** rejected as the default because totals change during the event and the audit trail becomes noisy.

## Approval required

The project owner must confirm D-03:

1. Which formula (option 1–6).
2. Parameter defaults and bounds, and whether they are event-wide or per challenge.
3. The retroactive policy: freeze at solve time (recommended) or recompute at close.
4. That the chosen formula and parameters will be published in the event rules.

Until confirmed, only `fixed` scoring is enabled.

---

## Related documents

- [Scoring and first blood](../modules/SCORING_AND_FIRST_BLOOD.md)
- [ADR-005 Scoring architecture](ADR-005-SCORING-ARCHITECTURE.md)
- [Scoring module tests](../security/SECURITY_TESTING.md) SI-10
- [Decision register](../planning/DECISION_REGISTER.md) D-03
