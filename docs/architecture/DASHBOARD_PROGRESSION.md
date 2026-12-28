# Participant Dashboard Progression and Insights

This document defines the display-only progression shown on the authenticated participant Dashboard Home. It does not change competition scoring, the score ledger, First Blood awards, or leaderboard tie-breaking.

## Sources of truth

| Dashboard value | Authoritative source |
| --- | --- |
| Competition points | `ScoreLedger` total via `scoring.ledger_total()` |
| Competition position | Public leaderboard via `scoring.leaderboard(public=True)` |
| Solved challenges | Unique `Solve` rows for the participant and event |
| Flag submissions | `Submission` rows for the participant and event, including incorrect and duplicate attempts |
| First Bloods | `Solve.is_first_blood` |
| Progression XP | Deterministic sum derived from the participant's `Solve` rows and challenge difficulty |
| Recently published challenges | Released challenges ordered by actual publication time |

Competition points and progression XP are separate. Progression XP is never written to `ScoreLedger` and never affects competition points or standings.

## Progression XP

Each unique solve adds a fixed difficulty weight:

| Difficulty | XP |
| --- | --- |
| Easy | 12 |
| Medium | 22 |
| Hard | 36 |
| Insane | 55 |
| Expert | 80 |

Progression XP is the sum of weights for the participant's authoritative solves in the event. Incorrect attempts, duplicates, hints, and First Blood bonuses do not add progression XP.

## Levels

Level 1 starts at 0 XP. The XP needed to advance from level `L` to `L + 1` is:

`50 + (L - 1) * 10`

The cumulative XP needed to reach level `L` is:

`(L - 1) * (5 * L + 40)`

The dashboard shows XP earned inside the current level, the current-level requirement, and the percentage of the current level completed. A level always completes before progression enters the next level.

## Rank tiers

Rank insignia represent progression tiers, not leaderboard position.

| Rank | Level range |
| --- | --- |
| Initiate | 1–2 |
| Analyst | 3–4 |
| Operator | 5–6 |
| Specialist | 7–9 |
| Expert | 10–12 |
| Elite | 13–15 |
| Master | 16–19 |
| Grandmaster | 20+ |

Each rank has original Digital Club artwork in `frontend/src/components/DashboardArt.tsx`. Rank changes follow the participant's level automatically.

The next-rank requirement shown on the dashboard is the cumulative XP required to reach the next tier's minimum level.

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

Personal activity is built from the participant's own `Solve` and `Submission` rows. It includes solves, First Bloods, incorrect attempts, level or rank milestones, and simple solve-count achievements. It does not use public feeds and therefore remains available to the participant when public standings are frozen or the participant has opted out of public listing.

Public standings and private performance are separate:

- Frozen scoreboard: public position is unavailable, while score, solves, attempts, First Bloods, progression, insights, and private activity still render.
- Hidden from public standings: public position is shown as hidden, while private performance still renders.
- Guests keep the existing guest payload and never receive challenge content, solve history, progression, or certificate fields.

## Verification

Backend coverage for these rules is in `backend/apps/registrations/tests/test_dashboard_experience.py`.
