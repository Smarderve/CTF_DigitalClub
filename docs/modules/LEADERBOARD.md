# Leaderboard — KIUT Cyber CTF

Owns: official rankings, standings projections, public results, and the freeze/publication behaviour.

The leaderboard is a **projection**. The [score ledger](SCORING_AND_FIRST_BLOOD.md) is the authority. If they disagree, the ledger wins and the projection is rebuilt.

Decisions applied: **D-04** (tie-breaking), **D-08** (polling), **D-13** (public privacy and opt-out) and **D-14** (scoreboard freeze), all accepted 2026-12-15.

---

## 1. Content

| Field | Source | Public (D-13) |
|---|---|---|
| Rank | Computed | Yes (public rank over listed competitors) |
| Competitor display name | Profile display name (defaults to full name, changeable) | Yes, unless the competitor opts out |
| Total score | Sum of ledger entries | Yes |
| Solved challenge count | Count of solves not reversed | Yes |
| Time the final total was reached (`last_scoring_at`) | Latest scoring event that produced the current total | Yes (relative timing; supports tie-break) |
| Per-challenge solve markers | Solves | Yes, per public visibility settings |
| First-blood holders | First-blood records | Yes, where relevant |
| University | Registration | Yes, unless the competitor opts out |
| Solve order / relative event timing | Solves | Yes, where relevant |

Never included: email, password, student ID/registration number, uploaded documents, IP addresses, session information, audit records, submission attempts of other competitors, flag guesses or submission contents.

### 1.1 Public-listing opt-out (D-13 accepted)

- Competitors may opt out of public leaderboard listing entirely (profile preference).
- An opted-out competitor is excluded from the public leaderboard and public solve feed, remains visible to authorised administrators, and continues to count in internal scoring and competition records. The competitor does not lose points or competition standing.
- **Public rank presentation:** public ranks are computed over publicly listed competitors only and are consecutive (1..n). An opted-out competitor creates no gap, no placeholder and no explanatory marker; absence never reveals identity or participation. Internal standings (administrators, results records) include everyone with an internal rank.
- Guests and unauthenticated visitors receive only permitted public leaderboard information (same allow-list as competitors).

## 2. Ranking rules (D-04 accepted)

Deterministic order:

1. **Higher total points.**
2. **Higher number of solves.**
3. **Earlier time at which the competitor reached their final total score** (the timestamp of the last scoring event that produced the current total, `last_scoring_at`).

Rules:

- No additional tie-break is introduced without explicit owner approval.
- The rule is published before the competition opens and is applied identically on every rebuild and in the results snapshot.
- Ranking inputs (total, solve count, `last_scoring_at`) are stored in the projection; the ranking function is pure and unit-tested.
- The ranking function must be deterministic: never rely on database row order.

## 3. Projection model

| Approach | Description | When to use |
|---|---|---|
| Computed on request | Sum the ledger and sort at read time | Small event, low traffic |
| Cached projection | A `LeaderboardEntry` row per competitor, refreshed on each scoring event | Normal case |
| Snapshot | Immutable results record at publication | Final results |

The projection must be **rebuildable at any time** from the ledger, solves and first blood. A rebuild is an administrative action (`leaderboard.manage`) and writes an audit entry.

```mermaid
flowchart LR
    L[Score ledger] --> P[Projection builder]
    S[Solve records] --> P
    F[First blood] --> P
    P --> E[LeaderboardEntry rows]
    E --> API[/api/v1/leaderboard/]
    E --> SNAP[ResultsSnapshot at publication]
```

Rules:

- Refresh the projection inside the same transaction as the scoring change by the caller (`submissions` for solves; the administration adjustment workflow for corrections). Never leave the board stale for a live solve.
- Never accept a rank or score from the client.
- Never let a competitor write to the projection directly.

## 4. Visibility phases

| Event state | What the leaderboard shows |
|---|---|
| `DRAFT`, `SCHEDULED` | Nothing, or a placeholder if the event is announced |
| `REGISTRATION_OPEN`, `REGISTRATION_CLOSED` | Participating competitor count if the event allows; no scores |
| `ACTIVE` | Live standings (public and internal) |
| `FROZEN` | Scoreboard freeze enabled (D-14): live leaderboard and live solve feed hidden from competitors and guests; administrators keep the live internal view; submissions and scoring continue |
| `CLOSED` | Last state; verification in progress notice |
| `RESULTS_PUBLISHED` | Final, authoritative standings from the snapshot |
| `ARCHIVED` | Same as published; read-only |

`FROZEN` is distinct from `ARCHIVED`. During `FROZEN` (freeze enabled), submissions are accepted and scored normally until the actual close; results become visible when administrators publish them. A freeze never stops scoring or rejects valid submissions.

## 5. Live updates (D-08 updated 2026-12-31)

The private notification feed and live challenge announcements now use authenticated SSE at `/api/v1/notifications/stream/` with one subscription per session; see [Notifications and SSE](NOTIFICATIONS_AND_SSE.md). The leaderboard and solve-feed HTTP endpoints remain independent of the transport.

Leaderboard/solve-feed pages may still use HTTP polling through their page hooks with the original D-08 defaults:

| Client | Interval |
|---|---|
| Competitor leaderboard updates (active) | ~5 seconds |
| Guest leaderboard updates (active) | ~10 seconds |
| Hidden / inactive browser tab | pause/backoff where implemented |
| On failure | backoff before retrying |

- Cache appropriate responses; a short server-side cache (a few seconds) of the standings payload may be used if measured load requires it.
- Polling and SSE hit the same authenticated, permission-filtered server data; no authorisation decision is cached.
- The notification provider does not poll full notification history; it uses SSE with Last-Event-ID replay and controlled count-based fallback.
- On the competitor's own solve, refetch immediately.

Requirements that hold regardless of transport:

1. Live data is display only. A page reload always reproduces the same result from the server.
2. The SSE channel authenticates with the same server-side session and applies the same role, event and university targeting.
3. A push message carries no data the role could not fetch directly.
4. The feed is truncated to a bounded number of recent events.
5. Every non-administrator poll respects the D-14 freeze and the D-13 opt-out.

## 6. Solve activity feed

A separate public feed, role-filtered and subject to D-13 and D-14:

| Field | Notes |
|---|---|
| Competitor display name | Public unless opted out (D-13) |
| University | Public unless opted out (D-13) |
| Challenge name and category | Public metadata |
| Solve order and relative time | Shown; absolute time in the API |
| First-blood marker | Shown on the first solve of a challenge |

Guests may see the feed, except during an enabled freeze (D-14) when the live solve feed is hidden from competitors and guests. The feed never leaks description text, hint text or flags, and never lists an opted-out competitor.

## 7. Final results

At `RESULTS_PUBLISHED`:

1. Run the ledger consistency checks.
2. Apply the D-04 ranking rule and re-ranking the final order.
3. Create an immutable `ResultsSnapshot` containing standings, per-challenge solve counts, first-blood records and a publication timestamp.
4. Mark the snapshot as the authoritative result for awards.
5. Keep earlier snapshots, if any, for history.

After publication, the standings displayed publicly come from the snapshot, not from the live projection. A correction requires reopening, a new audited correction (with the D-10 second-approval rule for post-publication adjustments) and a new snapshot.

## 8. Administrative operations

| Operation | Permission | Notes |
|---|---|---|
| Recalculate projection | `leaderboard.manage` | Audit entry with the reason |
| Hide a competitor from public standings | `leaderboard.manage` | An audited administrative hide; the ledger is untouched; the reason is recorded. Competitor opt-out is a profile preference, not this action. |
| Restore a hidden competitor | `leaderboard.manage` | Restores the previous state |
| Disqualify a competitor | `scoring.adjust` + `leaderboard.manage` | Correction entry plus visibility change; both audited |
| Publish results | `leaderboard.manage` | Requires passing consistency checks |
| Export standings | `leaderboard.manage` | CSV for awards; no personal contact data |

Hiding a competitor must be a first-class, audited state with a reason, not a filter applied in the UI.

## 9. Performance

| Concern | Approach |
|---|---|
| Many spectators polling | Short server-side cache (a few seconds) of the standings payload |
| Large leaderboard | Paginate the API; show the top N on the dashboard with a full view |
| Per-challenge matrix | Separate endpoint with pagination and category filters |
| Database load | Index on `(event, total_score desc, solved_count desc, last_scoring_at asc)` |

A cached payload must be invalidated or refreshed on a scoring event; a stale board during a live competition is a visible fairness problem. Cached payloads are still role-filtered and respect D-13 and D-14.

## 10. Edge cases

| Case | Behaviour |
|---|---|
| Competitor with zero solves | Listed with 0 points and ranked last among listed competitors, unless the event hides non-solvers |
| Opted-out competitor | Absent from public standings and public feed; internal standings include them; public ranks remain consecutive with no gap |
| Tied scores | Resolved by D-04 (points → solves → earlier time the final total was reached); never by database row order |
| A competitor is disqualified after publication | Reopen, correct, re-publish; both snapshots retained |
| A challenge is removed after solves exist | Solves remain in history; display may mark the challenge as retired |
| Projection is stale after a crash | Rebuild on startup or by admin action; the ledger is unaffected |
| Two competitors solve in the same second | Rank order determined by D-04 using timestamps with sufficient precision |
| Freeze enabled and a solve arrives | Accepted, scored and reflected in the administrators' live view; public board/feed remain hidden until publication |

## Accepted decisions

| ID | Topic | Status |
|---|---|---|
| D-04 | Ranking: total points → number of solves → earlier time final total was reached | Accepted |
| D-08 | Polling with documented defaults and backoff; API transport-independent | Accepted |
| D-13 | Display name + university; genuine public-listing opt-out; public ranks over listed competitors | Accepted |
| D-14 | Optional scoreboard freeze, default OFF; hides live board/feed; submissions and scoring continue | Accepted |

No open decision applies to this module.

## Related documents

- [Scoring and first blood](SCORING_AND_FIRST_BLOOD.md)
- [Competition lifecycle](../product/COMPETITION_LIFECYCLE.md)
- [Access control](../security/ACCESS_CONTROL.md)
- [LEADERBOARD_FLOW.md](../workflows/LEADERBOARD_FLOW.md)
