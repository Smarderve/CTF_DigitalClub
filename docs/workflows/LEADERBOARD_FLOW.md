# Leaderboard Flow — KIUT Cyber CTF

How standings are produced, kept consistent with the ledger, frozen and published. Rules live in [LEADERBOARD.md](../modules/LEADERBOARD.md); this document is the flow view.

**Status:** approved design. Applied decisions: D-04 (tie-break), D-08 (updated 2026-12-31: SSE for notifications/live activity, HTTP history/recovery), D-13 (public display and opt-out), D-14 (freeze).

---

## 1. Authority and projection

```mermaid
flowchart LR
    subgraph Authoritative["Authoritative (append-only)"]
        L[ScoreLedgerEntry]
        S[Solve]
        F[FirstBlood]
    end
    subgraph Derived["Derived (rebuildable)"]
        P[LeaderboardEntry]
    end
    subgraph Display["Display"]
        API[/GET /api/v1/leaderboard/]
        FE[React leaderboard + activity feed]
    end
    subgraph Final["Immutable"]
        SNAP[ResultsSnapshot]
    end
    L --> P
    S --> P
    F --> P
    P --> API
    EV[Event state + freeze_at] --> API
    API --> FE
    API --> SNAP
```

Rule: the ledger is the authority. If the projection disagrees with the ledger, rebuild the projection; never adjust the ledger to match the projection.

---

## 2. Update flow on a scoring event

```mermaid
sequenceDiagram
    participant SC as scoring
    participant OWNER as caller: submissions / administration adjustment workflow
    participant LB as leaderboard
    participant DB as PostgreSQL
    Note over OWNER: inside the scoring transaction (owner = submissions for a solve)
    SC->>SC: ledger entry written; total now = sum(deltas)
    OWNER->>LB: refresh_entry(user_id, event_id) [same tx]
    LB->>DB: read total, solved count, last_solve_at for user
    LB->>DB: rebuild ranking inputs for affected rows
    LB->>DB: UPSERT LeaderboardEntry(event, user)
    Note over DB: COMMIT with the scoring transaction
```

- For the first release the projection is refreshed **synchronously inside the scoring transaction**. This gives a bounded guarantee: a committed solve is immediately visible to rank computation.
- A later optimisation may move the refresh to an after-commit worker, but then the API must never present a stale board beyond a documented interval; until measured, keep the synchronous path.
- `POST /admin/leaderboard/recalculate` rebuilds every `LeaderboardEntry` for the event from the ledger/solves/first blood. It is audited and used after a crash or a consistency alarm.
- A rebuild is deterministic: same ledger + same tie-break rule = same order.

---

## 3. Ranking computation

```text
order by total_score DESC,
         solved_count DESC,
         last_scoring_at ASC        -- time the competitor reached their final total (D-04)
rank = position in that order   -- deterministic; never by database row order
```

| Input | Source |
|---|---|
| `total_score` | Sum of `score_ledger_entries.points_delta` for the user and event |
| `solved_count` | Count of `solves` for the user and event (not fully reversed) |
| `last_scoring_at` | Time of the last scoring event that produced the current total (D-04 tie-break) |
| `display_name`, `university` | Profile/registration snapshot, public unless the competitor opted out (D-13) |
| Public-listing opt-out | Competitors with the opt-out preference are omitted from **public** standings and from public ranks; internal standings include everyone; no gap or placeholder in public ranks (D-13) |
| Administrative exclusions | `leaderboard_exclusions` with `lifted_at IS NULL` are omitted from public standings, kept in the ledger |

The ranking function never trusts a client-provided order, score, rank or sort parameter. The public response paginates in server order.

**Tie-break (D-04 accepted, 2026-12-15):** higher total points, then higher number of solves, then earlier time the competitor reached their final total score. No other tie-break without owner approval. The rule is published before the competition.

---

## 4. Visibility phases

| Event state | Public leaderboard response | Notes |
|---|---|---|
| `DRAFT`, `SCHEDULED` | Hidden or placeholder | Per configuration |
| `REGISTRATION_OPEN`, `REGISTRATION_CLOSED` | Hidden or participant count only | No scores |
| `ACTIVE` | Live standings | Refreshed on each scoring event |
| `FROZEN` (freeze enabled, D-14) | Hidden from competitors and guests (live leaderboard and live solve feed); administrators keep the live internal view | Submissions accepted and scored normally until the actual close; results become visible at publication |
| `CLOSED` | Last public state + "verification in progress" | Corrections allowed |
| `RESULTS_PUBLISHED` | Final snapshot from `results_snapshots` | Authoritative |
| `ARCHIVED` | Same snapshot | Read-only |

Freeze semantics (D-14): optional per event, default OFF. When enabled, the live leaderboard and live solve feed are hidden from competitors and guests; administrators keep the live internal view; submissions continue to be accepted until the actual competition close; scoring and first-blood calculations continue normally; challenge metadata stays visible per normal permissions; published results include all solves recorded during the freeze. A freeze never stops scoring or silently rejects valid submissions.

---

## 5. Activity feed flow

```mermaid
flowchart TD
    SOLVE[New Solve committed] --> FEED[Activity query:<br/>display name, challenge name/category,<br/>solved_at, first_blood marker]
    FB[FirstBlood claimed] --> FEED
    FEED --> API[/GET /api/v1/leaderboard/activity/]
    API --> VIEW[Competitor / guest UI]
```

- The feed reads from solves and first blood, not from the attempt log.
- Public fields only: display name and university (unless the competitor opted out, D-13), challenge name and category, solve order and relative time, first-blood marker. No description, hint, flag, email or registration number.
- The feed is bounded and paginated; it is never a full history dump.
- An opted-out competitor does not appear in the public feed (D-13).
- When freeze is enabled (D-14), the live solve feed is hidden from competitors and guests during `FROZEN`; administrators keep the live view. Data recorded during the freeze is kept and shown at publication.

---

## 6. Final results flow

```mermaid
sequenceDiagram
    participant A as Administrator (leaderboard.manage)
    participant API as API
    participant LB as leaderboard
    participant SC as scoring
    participant EV as events
    participant DB as PostgreSQL
    A->>API: POST /admin/results/publish
    API->>LB: publish_results(actor, event)
    LB->>LB: permission leaderboard.manage; event CLOSED?
    LB->>SC: run_consistency_check(event)
    SC-->>LB: checks pass (or blocking list)
    alt checks pass
        LB->>DB: BEGIN
        LB->>LB: apply approved tie-break, compute final order
        LB->>DB: INSERT ResultsSnapshot (version, payload, published_at, published_by)
        LB->>EV: transition CLOSED -> RESULTS_PUBLISHED [same tx]
        LB->>DB: INSERT audit entry
        LB->>DB: COMMIT
        LB-->>A: 200 { snapshot_version }
    else checks fail
        LB-->>A: 409 CONSISTENCY_CHECK_FAILED { checks }
    end
```

- The snapshot payload contains standings, per-challenge solve counts, first-blood records, the tie-break rule used and only fields approved for public display.
- Published snapshots are immutable. A later correction requires reopening the event, a new correction with audit, and a new snapshot version. Both versions are kept.
- After publication, public standings come from the latest snapshot, not from the live projection.

---

## 7. Guest and public data boundary

| Field | Shown publicly | Source |
|---|---|---|
| Rank | Yes | Computed |
| Display name | Yes, unless opted out (D-13) | Registration snapshot / profile |
| University | Yes, unless opted out (D-13) | Registration |
| Score | Yes | Ledger sum |
| Solved count | Yes | Solves |
| Solve order / relative time | Yes | Solves |
| First-blood holder | Yes, where relevant | FirstBlood |
| Public rank | Yes; consecutive over publicly listed competitors only (D-13) | Computed |
| Email, registration number, documents | **Never** | — |
| Attempt history of others | **Never** | — |

The guest/payload contract test asserts the absence of private fields.

---

## 8. Caching and live updates

| Topic | Design | Status |
|---|---|---|
| Transport | Leaderboard/activity pages use HTTP JSON requests (leaderboard pages currently poll through `usePolling`); private notifications/live challenge events use authenticated SSE with after-commit dispatch and Last-Event-ID replay | D-08 updated for notification SSE |
| Cache | Optional short server cache (a few seconds) of the standings payload if measured load requires; invalidated or versioned on a scoring event; never caches authorisation | Optional; only if measured need |
| SSE | `/api/v1/notifications/stream/` delivers private notification and live challenge events; leaderboard HTTP response shape is unchanged | Implemented; D-08 updated |
| WebSockets | Not required and not introduced; SSE matches one-way notification delivery | Deferred |
| Reload guarantee | A page reload always reproduces the same order and totals from the server | Required |

No authorisation decision and no secret flag is ever cached.

---

## 9. Failure handling

| Situation | Behaviour |
|---|---|
| Projection stale after a crash | Rebuild on admin action or at start; ledger unaffected |
| Ledger and projection disagree | Consistency check flags it; publication blocked; rebuild projection |
| Two competitors solve in the same second | Tie-break rule applied with sufficient timestamp precision; deterministic fallback |
| Hidden competitor restored | Exclusion row lifted; projection shows them again (audited) |
| Recalculation while submissions are live | Runs in a transaction; uses a consistent ledger snapshot; no partial rows |
| Cache outage (if used) | Served from database; slower but correct |

---

## 10. Verification checklist

| Test | Group |
|---|---|
| Projection equals full ledger recomputation | LB / SI |
| Tie-break deterministic (points → solves → earlier time final total reached); repeated rebuild identical | LB |
| Freeze enabled (D-14): live board and solve feed hidden from competitors and guests; admins see live; submissions and scoring continue; results visible at publication | LB |
| Opted-out competitor absent from public board and feed; public ranks consecutive without gaps; internal standings include them | LB / GI |
| Published snapshot immutable; new version on correction | LB |
| Hidden competitor absent from public list, present in ledger | LB / AZ |
| Guest payload has no private fields | LB / GI |
| Publish blocked on consistency failure | SI |
| `POST /admin/leaderboard/recalculate` requires permission and audits | AZ |

---

## Related documents

- [Leaderboard module](../modules/LEADERBOARD.md)
- [Scoring and first blood](../modules/SCORING_AND_FIRST_BLOOD.md)
- [Submission and scoring flow](SUBMISSION_AND_SCORING_FLOW.md)
- [Competition lifecycle](../product/COMPETITION_LIFECYCLE.md)
- [ADR-007 Real-time updates](../decisions/ADR-007-REALTIME-UPDATES.md)
