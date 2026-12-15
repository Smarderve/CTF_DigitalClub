# Leaderboard — KIUT Cyber CTF

Owns: official rankings, standings projections, public results, and the freeze/publication behaviour.

The leaderboard is a **projection**. The [score ledger](SCORING_AND_FIRST_BLOOD.md) is the authority. If they disagree, the ledger wins and the projection is rebuilt.

---

## 1. Content

| Field | Source | Public |
|---|---|---|
| Rank | Computed | Yes |
| Competitor display name | Registration snapshot or profile display name | Per D-13 |
| Total score | Sum of ledger entries | Yes |
| Solved challenge count | Count of solves not reversed | Yes |
| Last solve time | Latest solve | Yes (used for tie-break) |
| Per-challenge solve markers | Solves | Yes, per public visibility settings |
| First-blood holders | First-blood records | Yes |
| University | Registration | Per D-13 |

Never included: email, university registration number, uploaded documents, submission attempts of other competitors, session or account identifiers.

## 2. Ranking rules

Ranking is derived, ordered by:

1. Total score, descending.
2. **Tie-break: not decided (D-04).** The register lists the candidate rules.

Candidate tie-break rules, for the owner to approve:

| Option | Rule | Effect |
|---|---|---|
| A | Earlier time of the competitor's last scoring event wins | Most common in CTF; rewards reaching a score sooner |
| B | Earlier time of first solve wins | Rewards starting strong |
| C | Fewer attempts to reach the score wins | Rewards precision; needs attempt data and can be gamed by not submitting |
| D | Shared rank for equal scores | Simplest and most defensible; produces duplicate ranks |

**Recommendation:** Option A. It is standard, needs no extra data, is easy to explain, and is stable when a competitor's score does not change. It must be published before the competition opens.

The ranking function must be deterministic: two competitors can never receive the same rank unless the chosen rule explicitly allows shared ranks.

## 3. Projection model

| Approach | Description | When to use |
|---|---|---|
| Computed on request | Sum the ledger and sort at read time | Small event, low traffic |
| Cached projection | A `LeaderboardEntry` row per competitor, refreshed on each scoring event | Normal case |
| Snapshot | Immutable results record at publication | Final results |

The projection must be **rebuildable at any time** from the ledger, solves and first blood. A rebuild is an administrative action and writes an audit entry.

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

- Refresh the projection inside the same transaction as the scoring change, or immediately after commit with a retry-safe worker. Never leave the board stale for a live solve without a bounded refresh guarantee.
- Never accept a rank or score from the client.
- Never let a competitor write to the projection directly.

## 4. Visibility phases

| Event state | What the leaderboard shows |
|---|---|
| `DRAFT`, `SCHEDULED` | Nothing, or a placeholder if the event is announced |
| `REGISTRATION_OPEN`, `REGISTRATION_CLOSED` | Participating competitor count if the event allows; no scores |
| `ACTIVE` | Live standings |
| `FROZEN` | Standings as of the freeze timestamp, clearly labelled |
| `CLOSED` | Last published state; verification in progress notice |
| `RESULTS_PUBLISHED` | Final, authoritative standings |
| `ARCHIVED` | Same as published; read-only |

During `FROZEN`, new solves are still recorded and scored. They appear after the freeze is lifted or at results publication.

## 5. Live updates

The transport is **not decided (D-08)**. The design must not depend on the choice.

| Option | Advantages | Disadvantages |
|---|---|---|
| Polling every N seconds | Simple, stateless, works through any proxy, easy to cache | Wasteful; a visible delay; load grows with spectators |
| Server-sent events | One connection, ordered server push, simple client API | One-way only; connection limits per browser over HTTP/1.1; proxy buffering issues |
| WebSockets | Bidirectional, low latency | More infrastructure, another auth path, reconnection and scaling complexity |
| Hybrid: initial fetch + polling with backoff | Simple and resilient | Delay remains |

**Recommendation:** start with polling (5–15 seconds during `ACTIVE`, slower otherwise) and a short server cache. Move to SSE only if polling load becomes a real problem at the event. Add WebSockets only if a feature genuinely needs bidirectional traffic.

Requirements that hold regardless:

1. Live data is display only. A page reload always reproduces the same result from the server.
2. Any push channel authenticates the same way as the API and applies the same role filtering.
3. A push message carries no data the role could not fetch directly.
4. The feed is truncated to a bounded number of recent events.

## 6. Solve activity feed

A separate public feed, also role-filtered:

| Field | Notes |
|---|---|
| Competitor display name | Per D-13 |
| Challenge name and category | Public metadata |
| Time of solve | Relative time in the UI, absolute in the API |
| First-blood marker | Shown on the first solve of a challenge |

Guests may see the feed. It must not leak description text, hint text or flags.

## 7. Final results

At `RESULTS_PUBLISHED`:

1. Run the ledger consistency checks.
2. Apply the approved tie-break rule, re-ranking the final order.
3. Create an immutable `ResultsSnapshot` containing standings, per-challenge solve counts, first-blood records and a publication timestamp.
4. Mark the snapshot as the authoritative result for awards.
5. Keep earlier snapshots, if any, for history.

After publication, the standings displayed publicly come from the snapshot, not from the live projection. A correction requires reopening, a new audited correction, and a new snapshot.

## 8. Administrative operations

| Operation | Permission | Notes |
|---|---|---|
| Recalculate projection | `leaderboard.manage` | Audit entry with the reason |
| Hide a competitor from standings | `leaderboard.manage` | Temporary; the ledger is untouched; the reason is recorded |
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
| Database load | Index on `(event, total_score desc, last_solve_at asc)` |

A cached payload must be invalidated or refreshed on a scoring event; a stale board during a live competition is a visible fairness problem.

## 10. Edge cases

| Case | Behaviour |
|---|---|
| Competitor with zero solves | Listed with 0 points, ranked last, unless the event hides non-solvers |
| Tied scores | Resolved by the approved rule; never by database row order |
| A competitor is disqualified after publication | Reopen, correct, re-publish; both snapshots retained |
| A challenge is removed after solves exist | Solves remain in history; display may mark the challenge as retired |
| Projection is stale after a crash | Rebuild on startup or by admin action; the ledger is unaffected |
| Two competitors solve in the same second | Rank order determined by the tie-break rule, using timestamps with sufficient precision |

## Open decisions

| ID | Topic |
|---|---|
| D-04 | Tie-breaking rules |
| D-08 | Real-time transport |
| D-13 | Public display of names and profile data |

## Related documents

- [Scoring and first blood](SCORING_AND_FIRST_BLOOD.md)
- [Competition lifecycle](../product/COMPETITION_LIFECYCLE.md)
- [Access control](../security/ACCESS_CONTROL.md)
- [API architecture](../architecture/API_ARCHITECTURE.md) §4.9
