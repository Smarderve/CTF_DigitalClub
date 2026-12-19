# University Allocations — KIUT Cyber CTF

Owns: university records, competitor and guest quotas, occupancy, and the atomic reservation that prevents overselling.

---

## 1. Policy

The initial allocation policy:

| University type | Competitor slots | Guest slots |
|---|---:|---:|
| KIUT | 5 | Unlimited |
| Each non-KIUT university | 5 | 10 |

**These values are data, not code.** An administrator with `allocation.manage` changes them per event. No application logic may contain a literal `5` or `10` as a capacity rule.

## 2. Entities

| Entity | Purpose |
|---|---|
| `University` | Institution record: name, short name, type (`KIUT`, `OTHER`), active flag |
| `UniversityAllocation` | Per event and university: `competitor_limit`, `guest_limit`, `competitor_reserved`, `guest_reserved` |

Allocations are per event. A new event starts from a template of the policy, and the template is copied rather than referenced, so editing one event never changes another.

## 3. Capacity arithmetic

Terminology used consistently across the documentation:

| Term | Definition |
|---|---|
| **Limit** | Configured maximum. `NULL` means unlimited. |
| **Reserved** | Slots currently held. Counts registrations in `SLOT_RESERVED`, `UNDER_REVIEW` and `APPROVED`. |
| **Occupied** | Reserved. Includes applications still awaiting review. |
| **Available** | `limit IS NULL` → unlimited; otherwise `limit - reserved`. |
| **Released** | The decrement that happens when a registration becomes `REJECTED`, `CANCELLED` or `EXPIRED`. |

Two counters are kept: `competitor_reserved` and `guest_reserved`. They are independent. A competitor application never consumes a guest slot, and vice versa.

## 4. Atomic reservation

The critical requirement: two applicants must not both take the last seat.

```mermaid
sequenceDiagram
    participant R1 as Registration A
    participant R2 as Registration B
    participant DB as PostgreSQL
    R1->>DB: BEGIN
    R2->>DB: BEGIN
    R1->>DB: UPDATE allocation<br/>SET competitor_reserved = competitor_reserved + 1<br/>WHERE event=E AND university=U<br/>AND (competitor_limit IS NULL<br/>OR competitor_reserved < competitor_limit)
    DB-->>R1: 1 row
    R2->>DB: same statement
    DB-->>R2: 0 rows (limit reached)
    R1->>DB: INSERT registration (SLOT_RESERVED)
    R1->>DB: COMMIT
    R2->>DB: ROLLBACK / handle no capacity
```

Rules:

1. The check and the increment are **one statement**. Never `SELECT` then `UPDATE` without locking.
2. If the update affects zero rows, there is no capacity. The caller must handle this as a normal business outcome, not an exception to the user.
3. The registration insert and the counter update share one transaction.
4. Release uses the same pattern in reverse, and must not drive the counter below zero (a check constraint enforces this).

### Why the conditional update

It is correct under any isolation level because the row write serialises the concurrent updates, and it avoids an extra round trip. `SELECT ... FOR UPDATE` on the same row is equally correct and may be used when the following logic needs the current values.

## 5. Reservation lifecycle (D-07 accepted)

| Step | Counter effect |
|---|---|
| Application submitted and capacity reserved | `+1` |
| Application approved | no change (still held) |
| Application rejected or cancelled before approval | `-1` (released immediately, same transaction) |
| Stale `SLOT_RESERVED` / `UNDER_REVIEW` expires (72-hour default review window) | `-1` (released automatically by the expiry job) |
| Approved cancellation before the event starts | `-1` (slot released and ticket revoked in the same transaction) |
| Approved cancellation after the event starts | no change (ticket revoked, slot not reallocated during play) |
| Administrator extends the review window | no change (bounded 48-hour extension, reasoned and audited) |
| Allocation limit lowered by an administrator | validated against `reserved` |

A released slot is available to another eligible applicant. Reapplication is allowed while registration remains open, subject to capacity. The expiry job is `release_stale_reservations`; see [REGISTRATION_AND_VERIFICATION.md](REGISTRATION_AND_VERIFICATION.md) §6.1–6.2.

## 6. Full-capacity behaviour

This is a graded experience, not a single rejection.

```mermaid
flowchart TD
    A[Competitor application] --> B{Competitor seat available?}
    B -->|Yes| C[Reserve, continue]
    B -->|No| D{Guest seat available?}
    D -->|Yes| E[Explain that competitor seats are full,<br/>offer guest registration]
    E --> F[Applicant chooses]
    F -->|Accept| G[Guest application with carried-over data]
    F -->|Decline| H[Application not created]
    D -->|No| I[Explain that all seats for this<br/>university are full,<br/>give KIUT Digital Club contact route]
    B -->|Unlimited| C
```

| Situation | Message content |
|---|---|
| Competitor full, guest available | Name the university, state that competitor places are full, offer the guest option, state the guest limit if finite |
| Both full | Name the university, state that all places are full, give the contact route, invite the applicant to retry while registration is open because released slots become available again (D-07) |
| University not configured | Do not offer it in the form |

Silent failure is not acceptable. The user must always know why they were not admitted.

## 7. Administration

### Reading

The allocation screen shows, per university: type, competitor limit, competitor reserved, competitor available, guest limit, guest reserved, guest available, and the count of pending reviews.

### Editing

| Change | Rules |
|---|---|
| Raise a limit | Allowed at any time before `REGISTRATION_CLOSED`; audited |
| Lower a limit to or above `reserved` | Allowed; audited |
| Lower a limit below `reserved` | Refused by default. A forced override is possible only with an explicit confirmation and a mandatory reason, and must be audited. Existing reservations are not evicted automatically; the administrator must resolve them deliberately. |
| Set guest limit to unlimited | `NULL`; audited |
| Deactivate a university | Refused while it has reservations for the event |
| Add a university | Available before `REGISTRATION_CLOSED` |

Every change writes an audit entry with the previous and new values.

### Bulk operations

A bulk allocation edit (for example setting all non-KIUT universities to the same value) is applied in one transaction with one audit entry per affected university.

## 8. Publication of capacity

| Audience | Data exposed |
|---|---|
| Anonymous, during registration | Whether a selected university has competitor and guest capacity. Aggregate only. |
| Competitor or guest | Own registration status |
| Administrator | Full occupancy detail |

The public capacity endpoint is a convenience. It is never the authority for admission. Two applicants can both see "1 place left"; the reservation decides.

To limit abuse, the public capacity endpoint is rate limited and does not expose exact reservation counts for a university, only whether capacity exists.

## 9. Edge cases

| Case | Required behaviour |
|---|---|
| Two applications arrive for the last seat in the same millisecond | One reserves, one receives the no-capacity flow. No double booking. |
| An administrator lowers a limit during a burst of applications | Both operations serialise on the allocation row. The lower limit is validated against the reserved count after the in-flight reservations complete. |
| A university is deactivated while applications exist | Refused; deactivation requires zero reservations. |
| An applicant selects a university that was removed from the event | Validation error on submit; the form's list is refreshed. |
| Unlimited guest capacity | Reservation still records the increment for reporting, but never blocks. A separate abuse control applies (rate limits, account verification). |
| A seat is released by expiry during an administrator's review | The reviewer is told the reservation lapsed before the decision is applied. The decision endpoint re-checks the reservation; an administrator may grant the bounded 48-hour extension only before expiry, with a reason and audit entry. |
| A reservation is past the 72-hour window without a decision | The expiry job moves it to `EXPIRED`, releases the slot atomically, revokes any active ticket and notifies the applicant. |
| Duplicate competitor registration number for the same university and event | Rejected by a unique constraint, with a clear message. |

## 10. Reporting

Administrators need, per event:

- Reserved and available slots per university and audience.
- Number of pending reviews per university.
- Number of releases in the last 24 hours.
- Universities at or over capacity.
- Total expected attendance, split by competitors and guests.

These are derived from the data and can be computed on demand; they do not need their own state.

## Related documents

- [Registration and verification](REGISTRATION_AND_VERIFICATION.md)
- [Database design](../architecture/DATABASE_DESIGN.md) §5
- [Requirements](../product/REQUIREMENTS.md) — FR-ALLOC-01 to FR-ALLOC-07
- [Security testing](../security/SECURITY_TESTING.md) — quota concurrency tests
