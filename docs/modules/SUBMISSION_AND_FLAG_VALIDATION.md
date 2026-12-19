# Submission and Flag Validation — KIUT Cyber CTF

Owns: the flag submission endpoint, the validation pipeline, attempt records, duplicate prevention and submission rate limits.

This is the highest-risk write path in the platform. Read it with [SCORING_AND_FIRST_BLOOD.md](SCORING_AND_FIRST_BLOOD.md) and [ACCESS_CONTROL.md](../security/ACCESS_CONTROL.md).

---

## 1. Input contract

Exactly two fields are accepted:

```json
{ "challenge": "<slug>", "flag": "KIUT{example}" }
```

Everything else is rejected with `400 UNEXPECTED_FIELD`. This includes, deliberately:

| Rejected field | Why it must never be accepted |
|---|---|
| `user_id`, `competitor`, `email` | Identity comes from the session |
| `points`, `score` | Points are computed server-side |
| `solved`, `is_correct` | The server decides |
| `first_blood` | Assigned atomically by the server |
| `submitted_at`, `timestamp` | Server time only |
| `challenge_id` combined with a different challenge in the body | One challenge per request |

A competitor who submits `{ challenge_id, flag, points: 999999, solved: true, user_id: 7, rank: 1 }` must be rejected, and the attempt recorded as a rejected attempt. The backend must not "ignore the extra fields and continue", because silent tolerance hides client bugs and attacker probing alike.

## 2. Pipeline

The order is significant. Each step fails closed.

```mermaid
flowchart TD
    A[POST /api/v1/submissions] --> B{1. Authenticated?}
    B -->|No| E401[401]
    B -->|Yes| C{2. Account ACTIVE?}
    C -->|No| E403a[403 NOT_ELIGIBLE]
    C -->|Yes| D{3. Role COMPETITOR<br/>and registration APPROVED?}
    D -->|No| E403b[403 NOT_ELIGIBLE]
    D -->|Yes| F{4. Event in ACTIVE or FROZEN?}
    F -->|No| E409[409 COMPETITION_CLOSED]
    F -->|Yes| G{5. Server time within deadline?}
    G -->|No| E409b[409 COMPETITION_CLOSED]
    G -->|Yes| H{6. Challenge available?}
    H -->|No| E404[404 NOT_AVAILABLE]
    H -->|Yes| I{7. Rate limit passed?}
    I -->|No| E429[429 RATE_LIMITED]
    I -->|Yes| J{8. Already solved?}
    J -->|Yes| K[200 ALREADY_SOLVED<br/>no points, attempt recorded]
    J -->|No| L[9. Compare flag server-side]
    L -->|Incorrect| M[200 INCORRECT<br/>attempt recorded]
    L -->|Correct| N[BEGIN transaction]
    N --> O[Create Solve, enforce uniqueness]
    O --> P[Create ScoreLedgerEntry]
    P --> Q[Assign first blood if none]
    Q --> R[Record Submission CORRECT]
    R --> S[COMMIT]
    S --> T[201 CORRECT + points + new total]
```

Steps 1–8 are read-only checks. Step 9 and later are the only place data changes.

## 3. Why this order

| Step | Reason for its position |
|---|---|
| Authentication before anything | There is no anonymous submission |
| Registration approval before state | A rejected user must not be able to probe challenge existence |
| State before challenge | A closed competition reveals nothing about challenges |
| Deadline before availability | A challenge retired mid-event still must respect the deadline |
| Availability before rate limit | A rate-limited probe of an unavailable challenge reveals less |
| Already-solved before comparison | Prevents using a solve to test flag variants |
| Comparison last | The expensive, secret-touching operation happens after all cheap refusals |

## 4. Flag comparison

| Aspect | Rule |
|---|---|
| Location | Server only. The compared value is never sent to the client. |
| Function | One utility, used only here, so behaviour cannot diverge |
| Normalisation | Per challenge configuration: trim whitespace, case sensitivity, prefix rule |
| Timing | Compare in a way that does not leak length or prefix information through timing. Constant-time comparison is preferred for fixed-length values. |
| Response detail | Never reveal "close", "correct length", "wrong prefix" or the expected length unless the challenge description publishes the format |
| Multiple accepted flags | Supported (primary plus alternates), all compared identically |
| Case-insensitive matching | Only if configured for that challenge |

## 5. Duplicate handling

| Situation | Behaviour |
|---|---|
| Competitor already solved the challenge | `200 ALREADY_SOLVED`, no new solve, no points, attempt recorded with outcome `DUPLICATE` |
| Two identical correct submissions arrive concurrently | The unique constraint on (challenge, user) allows exactly one solve; the loser receives `ALREADY_SOLVED`. Both attempts are recorded. |
| Competitor submits a different correct flag variant after solving | Same as already solved |
| Competitor solves the same challenge in a later event | Separate solve record per event |

Uniqueness is enforced by the database, not only by a check in application code. The application-level check exists only to produce a nicer response.

## 6. Transactional correctness

```mermaid
sequenceDiagram
    participant API as Submission service
    participant DB as PostgreSQL
    API->>DB: BEGIN
    API->>DB: SELECT challenge FOR UPDATE
    API->>API: compare flag
    API->>DB: INSERT Solve (event, challenge, user, solved_at)
    Note over DB: unique (challenge, user) prevents duplicates
    API->>DB: INSERT ScoreLedgerEntry (cause=SOLVE, points)
    API->>DB: UPDATE first_blood SET user=... WHERE challenge=? AND user IS NULL
    API->>DB: INSERT Submission (CORRECT)
    API->>DB: COMMIT
```

Requirements:

1. One transaction covers solve creation, ledger entry, first-blood assignment and the attempt record for the correct case.
2. If any step fails, nothing is committed. A competitor must never see "correct" without a score, or a score without a solve.
3. `solved_at` and ledger timestamps come from one clock source inside the transaction.
4. The first-blood row is claimed with a conditional write, not a read-then-write.

## 7. Attempt recording

Every attempt is recorded, including refusals.

| Field | Notes |
|---|---|
| Challenge, user, event | Foreign keys |
| Outcome | `CORRECT`, `INCORRECT`, `DUPLICATE`, `REJECTED_STATE`, `REJECTED_NOT_ELIGIBLE`, `RATE_LIMITED`, `MALFORMED` |
| Submitted value | Truncated and/or hashed. Never store a correct flag in plaintext in the attempt log. |
| Timestamp | Server time |
| Request id | For support correlation |
| Source | IP truncated or hashed per the privacy decision |

Attempt history powers:
- Competitor support ("did my submission go through?").
- Abuse detection (one account trying hundreds of flags).
- Fair-play review after the event.

Retention of attempts: submission attempts are retained until event end + 90 days (D-15 accepted).

## 8. Rate limiting

| Scope | Purpose | Suggested shape |
|---|---|---|
| Per competitor, per challenge | Stop brute force against one challenge | A small burst allowance plus a sustained rate |
| Per competitor, overall | Stop a script across the catalogue | A ceiling per minute |
| Per IP | Coarse protection | Applied at the proxy as well |
| Global event | Detect a broken client or an attack | Alarm threshold for administrators |

Responses:

- `429` with `Retry-After`.
- A clear message; never a generic failure that the competitor mistakes for a wrong flag.
- Rate-limited attempts are recorded with outcome `RATE_LIMITED`.

DRF throttling is a first layer, not the complete answer: its cache is not atomic and multiple workers can exceed the configured limit. The durable per-competitor counter belongs in the database.

## 9. Responses

| Outcome | Status | Body summary |
|---|---|---|
| Correct, first solve | `201` | `code: CORRECT`, points awarded, new total, `first_blood: true` |
| Correct, not first | `201` | `code: CORRECT`, points, new total, `first_blood: false` |
| Already solved | `200` | `code: ALREADY_SOLVED`, no points |
| Incorrect | `200` | `code: INCORRECT`, attempts remaining hint if configured |
| Competition closed | `409` | `code: COMPETITION_CLOSED` |
| Not eligible | `403` | `code: NOT_ELIGIBLE` |
| Challenge unavailable | `404` | `code: NOT_AVAILABLE` |
| Malformed body | `400` | `code: UNEXPECTED_FIELD` or `INVALID_INPUT` |
| Rate limited | `429` | `code: RATE_LIMITED`, `Retry-After` |

The response never includes: the expected flag, its length, its prefix, another competitor's data, or the number of other competitors who failed.

Scoreboard freeze (D-14) does not change submission processing: submissions continue to be accepted until the actual competition close, scoring and first blood continue normally, and a freeze must not stop scoring or silently reject valid submissions. Only the public live leaderboard and live solve feed are hidden from competitors and guests while the freeze is enabled.

## 10. Guest and administrator behaviour

| Role | Behaviour |
|---|---|
| Guest | `403 NOT_ELIGIBLE`. The endpoint is not merely hidden; it is refused. |
| Administrator | `403` unless they also hold an approved competitor registration for the event. Administrators do not submit flags through the API on behalf of competitors. |
| Suspended account | `403 NOT_ELIGIBLE` |
| Registration `UNDER_REVIEW` | `403 NOT_ELIGIBLE` with a message that the registration is not approved |
| Registration `APPROVED` but account `PENDING_VERIFICATION` | `403` with a verification message |

## 11. Security considerations

| Threat | Mitigation |
|---|---|
| Client supplies points or identity | Strict input allow-list; identity from the session |
| Brute-forcing flags | Rate limits, attempt recording, per-challenge counters, monitoring |
| Flag leakage through responses or errors | Flags excluded from serialisers; generic errors; no debug output |
| Duplicate scoring | Database unique constraint plus transactional insert |
| Race on first blood | Conditional claim inside the transaction |
| Replay of a successful submission | Harmless because of uniqueness; still recorded as a duplicate |
| Enumeration of challenge availability | `404` for unavailable challenges to competitors, absence from the list for guests |
| Abuse of the attempt log to store payloads | Truncate and encode stored input; treat it as untrusted data |

## Decision status

| ID | Status |
|---|---|
| D-06 | Resolved — hints are free in the first release; guests cannot access hints; per-challenge access limits are configurable; no `HINT` ledger entry and no hint deduction interacts with submission scoring (accepted 2026-12-15) |

## Related documents

- [Challenge engine](CHALLENGE_ENGINE.md)
- [Scoring and first blood](SCORING_AND_FIRST_BLOOD.md)
- [Access control](../security/ACCESS_CONTROL.md)
- [Security testing](../security/SECURITY_TESTING.md)
- [API architecture](../architecture/API_ARCHITECTURE.md) §4.7
