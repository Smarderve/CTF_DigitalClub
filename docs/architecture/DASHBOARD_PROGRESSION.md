# Participant Dashboard Progression and Insights

This document defines the independent player progression system shown on the authenticated participant Dashboard Home and public participant profile. It does not change competition scoring, the score ledger, First Blood competition bonuses, scoreboard freeze behaviour, or leaderboard tie-breaking.

Competition ranking and player progression are separate systems.

## Sources of truth

| Display value | Authoritative source |
| --- | --- |
| Competition points | `ScoreLedger` total via `scoring.ledger_total()` |
| Competition position | Public leaderboard via `scoring.leaderboard(public=True)` |
| Solved challenges | Unique `Solve` rows for the participant and event |
| Flag submissions | `Submission` rows for the participant and event, including incorrect and duplicate attempts |
| First Bloods | `Solve.is_first_blood` |
| Progression XP | Independent append-only `ProgressAward` ledger in `apps.progression` |
| Recently published challenges | Released challenges ordered by actual publication time |

Competition points and progression XP are separate. Progression XP is never written to `ScoreLedger`. Competition points and leaderboard position never determine XP, level, or tier. Progression tier never determines competition position.

## Progression XP

Each unique first solve adds progression XP from the difficulty recorded at solve time:

| Difficulty | Progression XP |
| --- | --- |
| Easy | 100 |
| Medium | 175 |
| Hard | 275 |
| Insane | 350 |
| Expert | 400 |

The existing challenge model supports both `INSANE` and `EXPERT`, so both have explicit values. Defaults are configurable in Django settings under `PROGRESSION_XP_BY_DIFFICULTY`.

XP is awarded only for a new authoritative solve. Incorrect flags, duplicate submissions, viewing a challenge, timers, and First Blood bonuses do not add progression XP. `ProgressAward` stores the participant, event, challenge, solve, XP, difficulty at solve time, reason, and timestamp. Unique constraints prevent duplicate awards for one participant and challenge solve. Solve awards can be recovered idempotently from immutable `Solve` rows.

## Levels

Level 1 starts at 0 XP. The XP needed to advance from level `L` to `L + 1` is:

`100 + 25 * (L - 1)`

The cumulative XP needed to reach level `L` is:

`100 * n + 25 * n * (n - 1) / 2`, where `n = L - 1`.

The level base and step are configurable with `PROGRESSION_LEVEL_BASE_XP` and `PROGRESSION_LEVEL_STEP_XP`. The dashboard and profile show total XP, XP earned inside the current level, the current-level requirement, the percentage completed, and XP remaining to the next level.

## Progression tiers

Tiers depend only on total progression XP, not on level or leaderboard position.

| Tier | Minimum total XP |
| --- | --- |
| Initiate | 0 |
| Analyst | 300 |
| Operator | 900 |
| Specialist | 1,800 |
| Expert | 3,000 |
| Elite | 5,000 |
| Master | 8,000 |
| Grandmaster | 12,000 |

Thresholds are configurable with `PROGRESSION_TIERS`. A tier upgrade happens automatically when total XP reaches its threshold. Earned XP is never removed on upgrade. The UI shows the next tier and the XP remaining to reach it.

Each tier has original transparent SVG artwork in `frontend/src/components/DashboardArt.tsx`.

## Solve transaction

`submissions.submit_flag()` keeps the existing transaction and scoring rules. A correct new solve:

1. Validates the flag.
2. Checks for an existing solve.
3. Creates the authoritative `Solve` record.
4. Awards competition points through the existing scoring service.
5. Records First Blood and its existing competition bonus where applicable.
6. Awards progression XP through `apps.progression.services.award_for_solve()`.
7. Recalculates level and tier from the progression ledger.
8. Returns updated competition and progression statistics.

All steps run in the same database transaction. Database constraints and the existing submission lock prevent duplicate solves, duplicate XP, and duplicate First Blood records.

## First Blood and achievements

First Blood reuses `Solve.is_first_blood`, its existing timestamp, and its unique per-challenge database constraint. The existing First Blood competition bonus is unchanged. No First Blood progression XP is added. The profile displays First Blood achievements separately, with a custom First Blood emblem.

Achievement history is built from real solves, progression awards, level-ups, tier upgrades, and First Bloods. No achievements are fabricated.

Configured solve-count achievements are set in `PROGRESSION_SOLVE_ACHIEVEMENTS`. Notifications use the existing notification system for level-up, tier-up, First Blood, and unlocked configured achievements under the optional `PROGRESSION` category.

## Administrative corrections

`POST /api/v1/admin/progression/adjustments/` requires the existing `scoring.adjust` permission. Corrections are append-only `ProgressAward` rows with the administrator recorded. Every correction writes an audit entry (`progression.adjustment`). Clients cannot submit XP values through participant endpoints.

## Recommendations

Recommended Challenges use only released, accessible challenges the participant has not solved. A deterministic score considers:

- Distance between challenge difficulty and the participant's current level target.
- Whether the category is new to the participant.
- Whether the participant has attempted the category or the specific challenge.
- Low solve counts, which indicate a more open challenge.
- Publication time as a final tie-breaker.

At most two recommendations are selected from one category before filling remaining slots. Each recommendation carries a transparent reason label derived from the same rules.

## New challenges

`new_challenges` contains released challenges ordered by actual publication time, newest first. For administrator publications the time comes from the corresponding `challenge-published:<id>` announcement. Seeded challenges use their stored creation time when no publication notice exists.

`is_new` is true only when the stored publication time is within the previous seven days. All seeded challenges and later administrator publications are real records; no release dates are fabricated.

## Activity and privacy

Personal activity is built from the participant's own `Solve`, `Submission`, and `ProgressAward` rows. It includes solves, First Bloods, incorrect attempts, level or tier milestones, and configured solve-count achievements. It does not use public feeds and therefore remains available when public standings are frozen or the participant has opted out of public listing.

Public standings and private performance are separate:

- Frozen scoreboard: public position is unavailable, while competition score, solves, attempts, First Bloods, progression, insights, and private activity still render.
- Hidden from public standings: public position is shown as hidden, while private performance still renders.
- Guests keep the existing guest payload and never receive challenge content, solve history, progression, or certificate fields.

## Verification

Backend coverage is in `backend/apps/progression/tests.py` and `backend/apps/registrations/tests/test_dashboard_experience.py`. Frontend coverage is in `frontend/src/pages/DashboardPage.test.tsx` and `frontend/src/pages/ParticipantProfilePage.test.tsx`. Existing scoring, leaderboard, and privacy tests continue to cover unchanged competition rules.
