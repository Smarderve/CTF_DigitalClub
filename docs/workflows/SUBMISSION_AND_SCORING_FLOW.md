# Submission and Scoring Flow — KIUT Cyber CTF

The most security-sensitive write path: from a submitted flag to a recorded solve, ledger entry, first blood and leaderboard update. Rules live in [SUBMISSION_AND_FLAG_VALIDATION.md](../modules/SUBMISSION_AND_FLAG_VALIDATION.md) and [SCORING_AND_FIRST_BLOOD.md](../modules/SCORING_AND_FIRST_BLOOD.md).

**Status:** approved design. Applied decisions: D-03 (fixed + logarithmic dynamic scoring with frozen awards; formula in ADR-006), D-04 (tie-break), D-06 (free hints), D-10 (second approval for sensitive adjustments), D-14 (submissions continue during freeze).

---

## 1. Full flow

```mermaid
sequenceDiagram
    participant C as Competitor
    participant API as API view
    participant SUB as submissions
    participant REG as registrations
    participant EV as events
    participant CH as challenges
    participant SC as scoring
    participant LB as leaderboard
    participant DB as PostgreSQL

    C->>API: POST /api/v1/submissions {challenge, flag}
    API->>API: allow-list shape — reject any other field with 400
    API->>SUB: submit_flag(actor, challenge_slug, flag, request_meta)

    SUB->>SUB: 1. actor authenticated (from session)
    SUB->>SUB: 2. account ACTIVE
    SUB->>REG: 3. role_for_event(user, event) + registration APPROVED
    SUB->>EV: 4. accepts_submissions(event) (state + server deadline)
    SUB->>EV: 5. server time inside event window
    SUB->>CH: 6. challenge open (published, available, window)
    SUB->>SUB: 7. rate limit (per competitor per challenge, per competitor overall)
    SUB->>SC: 8. has_solve(user, challenge)?
    CH-->>SUB: scoring_info (ChallengeScoringInfo value object)
    alt already solved
        SUB->>DB: INSERT Submission outcome=DUPLICATE
        SUB-->>API: ALREADY_SOLVED
        API-->>C: 200 { code: ALREADY_SOLVED }
    else not solved
        SUB->>CH: 9. match_flag(challenge, submitted) — server only
        alt incorrect
            SUB->>DB: INSERT Submission outcome=INCORRECT (value hashed/truncated)
            SUB-->>API: INCORRECT
            API-->>C: 200 { code: INCORRECT }
        else correct
            SUB->>DB: BEGIN
            SUB->>SC: 10. record_valid_solve(actor, challenge_id, event_id, scoring_info, server_now)
            SC->>DB: INSERT Solve (unique challenge_id, user_id)
            SC->>SC: 11. calculate value via scoring strategy from scoring_info
            SC->>DB: INSERT ScoreLedgerEntry (SOLVE, delta, scoring_context)
            SC->>DB: conditional claim FirstBlood (partial unique challenge_id)
            SUB->>LB: 12. refresh_entry(user, event) [same tx, called by submissions]
            LB->>DB: UPDATE LeaderboardEntry (total, rank order inputs)
            SUB->>DB: INSERT Submission outcome=CORRECT
            SUB->>DB: COMMIT
            SC-->>SUB: solve, points, new_total, first_blood
            SUB-->>API: CORRECT result
            API-->>C: 201 { code: CORRECT, points_awarded, new_total, first_blood, solved_at }
        end
    end
```

All refusals up to step 8 are read-only checks and fail closed. Steps 10–12 are the only data changes and are one transaction. A refusal still records an attempt where the schema allows (for example `REJECTED_STATE`, `REJECTED_NOT_ELIGIBLE`, `RATE_LIMITED`, `MALFORMED`), except when recording would itself leak existence to an unauthenticated caller.

---

## 2. Why each step is where it is

| Step | Reason |
|---|---|
| Shape allow-list first | Reject `points`, `score`, `user_id`, `rank`, `solved`, `first_blood` before any business logic. A silently ignored field hides client bugs and attacker probing |
| Identity from session | A client-supplied `user_id` is never read |
| Eligibility before event state | A rejected or guest caller must not learn the event's submission state |
| Event state before challenge | A closed event reveals nothing about challenges |
| Deadline uses server time | The frontend countdown is display only |
| Availability before rate limit? | Availability is checked before consuming a rate-limit token for a challenge that is closed; rate limiting still applies to every attempt path |
| Already-solved before comparison | Prevents using a solved challenge to probe flag variants |
| Flag comparison last before write | The secret-touching operation runs only after all cheap refusals |

---

## 3. Transaction integrity

| Item | Rule |
|---|---|
| Atomic unit | `Solve` insert, `ScoreLedgerEntry` insert, first-blood claim, leaderboard projection refresh, `Submission` row for the correct case — in one `transaction.atomic()` |
| Duplicate prevention | Unique `(challenge_id, user_id)` on `solves`. A concurrent duplicate violates the constraint; the transaction rolls back and the loser gets `ALREADY_SOLVED` with no points |
| First blood | Conditional insert/update inside the same transaction plus a partial unique index on active `first_bloods(challenge_id)`. Exactly one active winner |
| Clock | One server clock source inside the transaction for `solved_at`, ledger `created_at` and `achieved_at` |
| Rollback | Any failure rolls back everything. A competitor never sees "correct" without a score, or a score without a solve |
| Idempotency | `Idempotency-Key` optional; the unique solve constraint is the final guarantee against duplicate points |

### 3.1 Concurrent correct submissions from different competitors

```mermaid
sequenceDiagram
    participant A as Competitor A
    participant B as Competitor B
    participant DB as PostgreSQL
    A->>DB: BEGIN; optional challenges.lock_for_submission(challenge_id)
    B->>DB: BEGIN; same lock via challenges (waits) or goes straight to unique claim
    A->>DB: INSERT Solve(A) — ok
    A->>DB: INSERT FirstBlood(A) — unique challenge_id, ok
    A->>DB: INSERT ledger + submission; COMMIT
    B->>DB: acquires lock
    B->>DB: INSERT Solve(B) — ok (different user)
    B->>DB: INSERT FirstBlood(B) ON CONFLICT DO NOTHING / conditional — 0 rows
    B->>DB: INSERT ledger for B (no first-blood bonus); COMMIT
    Note over A,B: Exactly one first blood: A, the first committed valid solve
```

The result is decided by database ordering, not by arrival time or client timestamps. Two requests a millisecond apart resolve to one winner, and that result is final unless an audited promotion is made.

If the lock on the challenge row is skipped and only the unique constraint on `first_bloods` is used, the same guarantee holds; the lock is recommended to keep ordering obvious and to avoid unnecessary conflict retries.

---

## 4. Invalid submissions and abuse controls

| Case | Outcome recorded | Response | Protection |
|---|---|---|---|
| Wrong flag | `INCORRECT` | `200 INCORRECT` | Never reveal closeness, length, prefix or expected length |
| Missing/unknown field, extra field | `MALFORMED` | `400 UNEXPECTED_FIELD` | Strict allow-list |
| Event closed / past deadline | `REJECTED_STATE` | `409 COMPETITION_CLOSED` | Server state/time |
| Guest, unapproved, suspended | `REJECTED_NOT_ELIGIBLE` | `403 NOT_ELIGIBLE` | Role + registration |
| Challenge unavailable | (no attempt or `REJECTED_STATE`) | `404 NOT_AVAILABLE` | Availability guard |
| Rate limit exceeded | `RATE_LIMITED` | `429 RATE_LIMITED` + `Retry-After` | Per competitor per challenge and overall, durable counters |
| Already solved | `DUPLICATE` | `200 ALREADY_SOLVED` | Unique solve |

Controls:

- The submitted value is stored hashed or truncated (never a correct flag in plaintext). The attempt log exists for support, abuse analysis and fair-play review.
- Per-competitor and per-challenge counters live in the database for durable limits; DRF throttling is a first layer only, and coarse per-IP limits belong at the proxy.
- A sustained rate, many accounts hitting one challenge, or a broken client raises an alarm threshold recorded in the audit log for `submission.monitor` staff.
- Repeated attempts against one challenge are a normal CTF activity; permanent or automatic bans are not applied without an organiser decision. Temporary rate limits are self-expiring and must not lock a real competitor out of the event.
- Responses are uniform in shape and do not vary with flag closeness.

---

## 5. Scoring strategy (accepted, D-03)

```text
ScoreStrategy.calculate(config, solve_count_before) -> int

fixed:             base_points
logarithmic_decay: ln-based decay between initial_points and minimum_points (ADR-006)
```

- `scoring.calculate_challenge_value()` selects the strategy from `ScoringRule.strategy_key`. Only `fixed` and `logarithmic_decay` are enabled in the first release. The submission pipeline never contains a formula.
- Dynamic formula: with `solve_count_before` valid solves before this solve and `decay_span` the number of solves at which the floor is reached:

  ```text
  if solve_count_before = 0: value = initial_points
  elif solve_count_before >= decay_span: value = minimum_points
  else: value = initial_points - (initial_points - minimum_points)
                * ln(1 + solve_count_before) / ln(1 + decay_span)
  awarded_points = max(minimum_points, min(initial_points, round_half_up(value)))
  ```

- Parameters are validated when configured (`initial_points > 0`, `0 <= minimum_points <= initial_points`, `decay_span >= 1`), stored on `scoring_rules` (per event or per challenge override), and evaluated with fixed-precision `Decimal` (28 digits) and half-up rounding.
- The value used is written into the ledger entry together with a `scoring_context` snapshot (mode, `initial_points`, `minimum_points`, `decay_span`, `solve_count_before`, computed value, rule version).
- Changing the formula affects **future** solves only. The ledger is append-only.

### 5.1 Dynamic value and historical points (D-03 accepted)

- **Frozen awards:** each solver keeps the value computed when they solved. Future solves never change earlier awards; totals never change retroactively.
- **Exceptional retroactive revaluation:** only as a separate, auditable `RULE_REVALUATION` ledger entry; never by editing rows and not the default.

---

## 6. Administrative correction flow

```mermaid
sequenceDiagram
    participant A as Scorekeeper
    participant API as API
    participant SC as scoring
    participant LB as leaderboard
    participant DB as PostgreSQL
    A->>API: POST /admin/scoring/adjustments {competitor, challenge, type, delta, reason}
    API->>API: permission scoring.adjust, not self; open transaction (workflow owns it)
    API->>SC: adjust_score(actor, target, delta, type, reason)
    SC->>SC: validate reason, delta, type, not self, threshold, event state
    SC->>DB: read previous total from ledger (never from request)
    SC->>DB: INSERT ScoreLedgerEntry (cause ADMIN_CORRECTION, previous_entry)
    SC->>DB: INSERT audit entry
    SC-->>API: new ledger entry + new total
    API->>LB: refresh_entry(competitor, event) [same tx, called by the workflow]
    LB->>DB: UPDATE LeaderboardEntry
    API->>DB: COMMIT
    API-->>A: 201
```

Rules: history is never edited; a correction is a new ledger row; a reason and an audit record are mandatory; a second authorised approval is required for adjustments exceeding 10% of the current leader's score and for any adjustment after `RESULTS_PUBLISHED` (the requester cannot approve their own request); corrections after publication require reopening the event; the competitor sees their corrected history.

---

## 7. Freeze, close and results

| State | Submission accepted? | Points recorded? | Public standings |
|---|---|---|---|
| `ACTIVE` | Yes | Yes | Live |
| `FROZEN` (freeze enabled, D-14) | Yes, until the actual close | Yes | Hidden from competitors and guests; administrators see the live board |
| `CLOSED` | No | No new awards; corrections allowed | Last state, verification notice |
| `RESULTS_PUBLISHED` | No | No corrections without reopening | Final snapshot |

At results publication the ledger consistency check runs (INT-49); a mismatch blocks publication until resolved or overridden with audit.

---

## 8. Failure matrix

| Failure | Result |
|---|---|
| Database error inside transaction | Full rollback; `500` generic; no partial solve or points |
| Redis/cache unavailable (if used) | Submission unaffected; database path is authoritative |
| Duplicate submit click | Unique constraint returns `ALREADY_SOLVED` on the second request; no double points |
| Email down | Not in this path; no effect |
| Challenge lock timeout | Return a retryable error or retry once inside the service; never a partial write |

---

## 9. Verification checklist

| Test | Group |
|---|---|
| Valid flag creates solve, ledger entry, submission, first blood | FV / SI |
| Invalid flag creates no solve, no ledger entry, records attempt | FV |
| Body with `points`, `user_id`, `solved`, `first_blood`, `rank` rejected | SI |
| Duplicate submission returns `ALREADY_SOLVED`, no second points | SI |
| Concurrent identical correct submissions → one solve | SI |
| Concurrent correct submissions from two competitors → one first blood | SI |
| Guest, unapproved, suspended refused | GI / AZ |
| Closed event and past deadline refused | FV |
| Rate limit returns 429 and records attempt | FV |
| Ledger total equals sum; projection matches; strategy unit tests | SI |
| Self-correction refused; history not editable | SI / AZ |

---

## Related documents

- [Submission and flag validation](../modules/SUBMISSION_AND_FLAG_VALIDATION.md)
- [Scoring and first blood](../modules/SCORING_AND_FIRST_BLOOD.md)
- [Leaderboard flow](LEADERBOARD_FLOW.md)
- [Data integrity rules](../database/DATA_INTEGRITY_RULES.md)
- [ADR-005 Scoring architecture](../decisions/ADR-005-SCORING-ARCHITECTURE.md)
- [ADR-006 Dynamic scoring](../decisions/ADR-006-DYNAMIC-SCORING.md)
