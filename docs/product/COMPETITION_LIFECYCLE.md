# Competition Lifecycle — KIUT Cyber CTF

The event lifecycle is a state machine enforced by the backend. The frontend may display the state; it may not decide it.

---

## 1. States

| State | Meaning | Registrations | Submissions | Visible to public |
|---|---|---|---|---|
| `DRAFT` | Event being created. Not announced. | Closed | Refused | No |
| `SCHEDULED` | Event announced with dates. Content being prepared. | Closed | Refused | Landing page only, if enabled |
| `REGISTRATION_OPEN` | Accepting competitor and guest applications. | Open | Refused | Yes |
| `REGISTRATION_CLOSED` | No new applications. Review continues. | Closed | Refused | Yes |
| `ACTIVE` | Competition running. Challenges delivered. | Closed | **Accepted** | Yes |
| `FROZEN` | Optional scoreboard freeze enabled (D-14); submissions and scoring continue; live board and live solve feed hidden from competitors and guests; administrators keep the live view. | Closed | Accepted | Yes, without live board/feed |
| `CLOSED` | Competition over. No submissions. Final verification in progress. | Closed | **Refused** | Yes |
| `RESULTS_PUBLISHED` | Final standings published as an authoritative snapshot. | Closed | Refused | Yes |
| `ARCHIVED` | Read-only historical record. | Closed | Refused | Optional |

`FROZEN` is an optional per-event state controlled by the event's scoreboard-freeze setting, which defaults to **OFF** (D-14). It is modelled separately so the freeze timestamp is explicit. `FROZEN` is distinct from `ARCHIVED`: a frozen event is still running and accepts submissions; an archived event is a read-only historical record whose original challenge attachments have been removed from active storage (D-12).

## 2. Transitions

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> SCHEDULED: publish schedule
    DRAFT --> [*]: discard draft
    SCHEDULED --> REGISTRATION_OPEN: open registration
    REGISTRATION_OPEN --> REGISTRATION_CLOSED: close registration
    REGISTRATION_CLOSED --> REGISTRATION_OPEN: reopen (explicit, audited)
    REGISTRATION_CLOSED --> ACTIVE: start competition
    ACTIVE --> FROZEN: freeze scoreboard
    FROZEN --> ACTIVE: unfreeze
    ACTIVE --> CLOSED: close competition
    FROZEN --> CLOSED: close competition
    CLOSED --> ACTIVE: reopen for a correction window (audited, exceptional)
    CLOSED --> RESULTS_PUBLISHED: publish final results
    RESULTS_PUBLISHED --> ARCHIVED: archive event
    ARCHIVED --> [*]
```

Every transition requires the `event.transition` permission, is validated against the guard conditions below, and writes an audit entry with the previous state, the new state, the actor and an optional reason.

## 3. Transition guards

| Transition | Guards |
|---|---|
| `DRAFT → SCHEDULED` | Event name, timezone, start and end times present and ordered. |
| `SCHEDULED → REGISTRATION_OPEN` | Registration start time reached or an administrator opens it early; at least one university with capacity configured; registration form configuration valid. |
| `REGISTRATION_OPEN → REGISTRATION_CLOSED` | None beyond permission and reason. |
| `REGISTRATION_CLOSED → REGISTRATION_OPEN` | Reason required; audited; existing reservations are preserved. |
| `REGISTRATION_CLOSED → ACTIVE` | At least one published challenge; every available challenge has a valid flag configuration; no unreviewed blocking configuration error; event start time reached or an explicit early start. |
| `ACTIVE → FROZEN` | Scoreboard freeze is enabled for the event and a freeze time is configured or explicitly set (D-14). |
| `ACTIVE/FROZEN → CLOSED` | Reason optional; the closing timestamp is recorded and is definitive for late submissions. |
| `CLOSED → ACTIVE` | Reason required; the reopening window ends at an explicit timestamp; audited as an exceptional operation. |
| `CLOSED → RESULTS_PUBLISHED` | Ledger consistency check passed; final standings generated. |
| `RESULTS_PUBLISHED → ARCHIVED` | None beyond permission. Archival removes original challenge attachments from active storage (D-12) and starts the D-15 retention schedule. |

## 4. Deadline enforcement

1. The event stores `registration_opens_at`, `registration_closes_at`, `starts_at`, `ends_at` in UTC, with a display timezone for the event.
2. The backend compares the current server time with these values on every relevant request. The comparison is the authority.
3. A frontend countdown is a display of the server's reported time. It is never a control.
4. A submission is accepted when the server receives it inside the window **and** the event state accepts submissions. Requests in flight at the closing second are decided by server time at processing, and the recorded decision is final.
5. Clock drift between servers is handled by using the database or one designated application clock source for deadline decisions.

## 5. Per-challenge availability

Independent of event state, a challenge has its own availability:

| Challenge state | Competitor visible | Guest metadata visible |
|---|---|---|
| `DRAFT` | No | No |
| `PUBLISHED`, not yet available | No | No |
| `PUBLISHED`, available | Yes | Yes (metadata only) |
| `PUBLISHED`, unavailable (retired early) | No | Yes, marked unavailable |
| `ARCHIVED` | No | Optional |

Availability is decided by `available_from`, `available_until`, and an explicit availability flag. A challenge cannot be solved before it is available or after it is retired.

## 6. Scoreboard visibility phases

| Phase | Leaderboard behaviour |
|---|---|
| Before `ACTIVE` | Empty or hidden, according to configuration |
| `ACTIVE` | Live standings |
| `FROZEN` (freeze enabled, D-14) | Live leaderboard and live solve feed hidden from competitors and guests; administrators keep the live internal view; submissions continue to be accepted until the actual close; scoring and first blood continue normally; challenge metadata stays visible per normal permissions; results become visible when administrators publish them |
| `CLOSED` | Standings remain at the last published state; verification happens out of public view |
| `RESULTS_PUBLISHED` | Final authoritative standings with tie-breaking applied |
| `ARCHIVED` | Same as published; no recalculation; read-only |

Freeze semantics are fixed by D-14: a freeze must never stop scoring or silently reject valid submissions; data recorded during the freeze is never discarded, and published results include it. Scoreboard freeze is default OFF.

## 7. What the backend enforces per state

| Operation | Required state |
|---|---|
| Create or edit registration | `REGISTRATION_OPEN` |
| Approve or reject a registration | `REGISTRATION_OPEN` or `REGISTRATION_CLOSED` |
| Issue a ticket | Registration `APPROVED` and event not `ARCHIVED` |
| Check in an attendee | Event `ACTIVE`, `FROZEN`, or an explicit check-in window |
| Read a challenge description | `ACTIVE` or `FROZEN`, challenge available, competitor role |
| Submit a flag | `ACTIVE` or `FROZEN` (submissions continue during freeze, D-14), challenge available, competitor role, registration approved |
| Adjust a score | Any state before `RESULTS_PUBLISHED`, with `scoring.adjust`; after publication only with an explicit reopening |
| Publish results | `CLOSED` |
| Edit challenges | Before `ACTIVE`, or with `challenge.manage` during the event for availability fixes only |

## 8. Failure and recovery

| Situation | Behaviour |
|---|---|
| Event must start late | Transition to `ACTIVE` when ready; the recorded `starts_at` remains the historical plan, and the actual start is stored separately |
| A challenge is broken during the event | Unpublish availability. Existing solves stand unless a `scoring.adjust` correction removes them, with a reason. |
| The platform has an outage during the competition | The closing deadline is evaluated against the configured `ends_at`. Extending the deadline is an audited administrative action, announced to participants. |
| Results published in error | Do not edit published standings. Reopen, correct with audit, publish again; both publications are retained. |

## Related documents

- [Requirements](REQUIREMENTS.md) — FR-EVENT-01 to FR-EVENT-06
- [User flows](USER_FLOWS.md)
- [Challenge engine](../modules/CHALLENGE_ENGINE.md)
- [Leaderboard](../modules/LEADERBOARD.md)
- [Administration](../modules/ADMINISTRATION.md)
