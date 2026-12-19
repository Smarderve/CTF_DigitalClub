# Registration Architecture — KIUT Cyber CTF

The end-to-end registration workflow: competitor and guest registration, slot reservation under concurrency, review and decisions, and the edge cases around capacity. State definitions are in [REGISTRATION_AND_VERIFICATION.md](../modules/REGISTRATION_AND_VERIFICATION.md) and capacity arithmetic in [UNIVERSITY_ALLOCATIONS.md](../modules/UNIVERSITY_ALLOCATIONS.md).

**Status:** approved design. Applied decisions: D-05 (reduced fields; document only when the event requires it) and D-07 (72-hour review window, automatic expiry, release rules, 48-hour audited extension).

---

## 1. Actors and data

```mermaid
flowchart LR
    A[Applicant] -->|submits| R[Registration]
    R -->|reserves| UA[UniversityAllocation counter]
    R -->|creates / references| U[User account]
    R -->|reviewed by| V[RegistrationVerification]
    R -->|decided| T[Ticket on approval]
    R -->|audited| AUD[AuditLog]
```

| Actor | Action | Permission |
|---|---|---|
| Applicant | Submit registration | Anonymous (event in `REGISTRATION_OPEN`) |
| Applicant | Cancel own registration | Owner; release rules per D-07 |
| Reviewer | Read applications and documents, record verification | `registration.review` |
| Approver | Approve or reject | `registration.decide` |
| Administrator | Edit allocations | `allocation.manage` |

---

## 2. Competitor registration flow

```mermaid
sequenceDiagram
    participant A as Applicant browser
    participant API as API
    participant REG as registrations
    participant UNI as universities
    participant ACC as accounts
    participant DB as PostgreSQL
    A->>API: POST /api/v1/registrations (competitor)
    API->>API: serializer validates shape (field list per D-05)
    API->>REG: submit_registration(event, data)
    REG->>REG: event REGISTRATION_OPEN + window? university active? fields valid? uniqueness?
    REG->>DB: BEGIN
    REG->>UNI: reserve_slot(event, university, COMPETITOR) [same tx]
    UNI->>DB: UPDATE university_allocations SET competitor_reserved = competitor_reserved + 1 WHERE ... AND (competitor_limit IS NULL OR competitor_reserved < competitor_limit)
    alt 1 row updated
        UNI-->>REG: reserved
        REG->>ACC: create account PENDING_VERIFICATION (if email new)
        ACC->>DB: INSERT user
        REG->>DB: INSERT registration (SLOT_RESERVED, then queued UNDER_REVIEW; review deadline = now + 72 hours)
        REG->>DB: COMMIT
        REG-->>API: created
        API-->>A: 201 { status, next_step: "verify_email" }
        Note over REG: send verification email after commit
    else 0 rows updated
        UNI-->>REG: no capacity
        REG->>DB: ROLLBACK
        REG->>UNI: offer guest path? check guest available
        alt guest capacity exists
            REG-->>API: COMPETITOR_CAPACITY_FULL { guest_available: true }
            API-->>A: 409 + guest option
        else guest full too
            REG-->>API: ALL_CAPACITY_FULL { contact_route }
            API-->>A: 409 + contact KIUT Digital Club message
        end
    end
```

**Step rules**

1. Shape validation (field format) happens in the serialiser. Capacity, uniqueness and state are checked in the service.
2. The reservation and the registration insert are in **one transaction**. The account creation for a new email is in the same transaction; the verification email is sent after commit.
3. If the applicant's email already has an account and the request is **anonymous** (no session), return `409 EMAIL_ACCOUNT_EXISTS`: the applicant logs in and submits the registration from their session; the body then omits the password. Account creation and password verification are never combined into one anonymous request. A logged-in user without a registration references their own account without re-creating it. If the account's email is still unverified, the flow resumes verification.
4. If the applicant already has a registration for this event, return `409 DUPLICATE_REGISTRATION` (no silent overwrite).
5. A competitor registration number already used for `(event, university)` returns `409 DUPLICATE_REGISTRATION_NUMBER`.
6. A failed reservation leaves no partial registration.

---

## 3. Guest registration flow

The same sequence with `audience = GUEST`:

- The slot is reserved against `guest_reserved` and `guest_limit` (which may be `NULL` = unlimited).
- Guest fields are the smaller set (D-05).
- No registration number is required; no document is required unless the event requires identification for venue access.
- Full guest capacity returns `ALL_CAPACITY_FULL` with the contact message. There is no fallback below guest (a spectator cannot become a competitor).

A guest application never consumes a competitor slot and vice versa. The two counters are independent.

---

## 4. Competitor allocation full

```mermaid
flowchart TD
    A[Competitor submits] --> B{Competitor seat available?}
    B -->|Yes| C[Reserve + create registration]
    B -->|No| D{Guest seat available?}
    D -->|Yes| E[Return COMPETITOR_CAPACITY_FULL with guest_available=true<br/>UI offers guest registration with carried-over data]
    E --> F{Applicant chooses}
    F -->|Accept| G[Submit guest registration (separate request)]
    F -->|Decline| H[No application created]
    D -->|No| I[Return ALL_CAPACITY_FULL with university name and<br/>KIUT Digital Club contact route]
```

Rules:

- The guest offer is a new explicit request by the applicant. The server does not silently change the audience.
- If both are full, the message names the university and gives the contact route. Silent refusal is not allowed.
- The guest offer applies only if the event allows guest registration at that moment (`REGISTRATION_OPEN`).

---

## 5. Review and decision

```mermaid
sequenceDiagram
    participant V as Reviewer
    participant D as Approver
    participant API as API
    participant REG as registrations
    participant ACC as accounts
    participant DB as PostgreSQL
    participant UNI as universities
    V->>API: GET /admin/registrations (registration.review)
    V->>API: GET /admin/registrations/{id} + document (audited)
    V->>API: POST /admin/registrations/{id}/verification (type, outcome, notes)
    D->>API: POST /admin/registrations/{id}/decision {decision, reason}
    API->>REG: decide_registration(actor, registration, decision, reason)
    REG->>REG: permission, not self, status in review, reason on reject
    REG->>DB: BEGIN
    REG->>DB: SELECT registration FOR UPDATE
    alt APPROVED
        REG->>DB: UPDATE registration status = APPROVED
        Note over REG,ACC: approval does not bypass email verification; account ACTIVE only after verify_email or audited admin force-activate
        REG->>DB: INSERT ticket (ISSUED, opaque reference, same tx)
        REG->>DB: INSERT RegistrationVerification / audit entry
    else REJECTED
        REG->>DB: UPDATE registration status = REJECTED
        REG->>UNI: release_slot in same tx
        REG->>DB: revoke any ticket
        REG->>DB: INSERT audit entry
    end
    REG->>DB: COMMIT
    REG-->>API: result
    Note over REG: notification queued after commit
    API-->>D: 200 { status, ticket_issued }
```

Rules:

- Verification is recorded separately from the decision; the verifier and the approver can be different people.
- Decision requires `registration.decide`; self-decision is refused.
- Approval does not activate an unverified account. The account becomes `ACTIVE` on email verification, or an administrator with `participant.manage` force-activates after an identity check (audited). The ticket is issued on approval regardless of email verification state, and check-in still requires the ticket's registration to be `APPROVED`.
- A decision on an already-decided registration returns `409 ALREADY_DECIDED` unless the audited override path is used with a reason.
- Batch approval calls the same service per item; each item has its own audit entry and the confirmation lists every affected application.

---

## 6. Concurrency: two applicants for the last seat

```mermaid
sequenceDiagram
    participant A as Applicant A
    participant B as Applicant B
    participant DB as PostgreSQL
    A->>DB: BEGIN
    B->>DB: BEGIN
    A->>DB: UPDATE university_allocations SET competitor_reserved = competitor_reserved + 1 WHERE event=3 AND university=7 AND (competitor_limit IS NULL OR competitor_reserved < competitor_limit)
    DB-->>A: 1 row (reserved now 5 of 5)
    B->>DB: same UPDATE (blocks until A commits)
    A->>DB: INSERT registration A
    A->>DB: COMMIT
    B->>DB: UPDATE re-evaluates WHERE against committed row
    DB-->>B: 0 rows
    B->>DB: ROLLBACK
    B-->>B: handle COMPETITOR_CAPACITY_FULL flow (no exception to user)
```

Why this works:

- In PostgreSQL `READ COMMITTED`, a concurrent updater waits for the first transaction; after commit it re-checks the `WHERE` condition against the updated row. The second update affects 0 rows because `reserved < limit` is now false.
- A check constraint `competitor_reserved <= competitor_limit` (when the limit is not null) is the backstop against any code path that skips the conditional update.
- There is no read-then-write gap and no lock held while waiting for external services.
- A read-only capacity display (`GET /universities/capacity`) may show "available" to both users before either submits; the reservation decides.

---

## 7. Edge cases

| Case | Required behaviour | Status |
|---|---|---|
| Registration rejected | Status `REJECTED`; slot released in the same transaction; ticket revoked if any; applicant notified with reason; audit entry | Accepted (D-07) |
| Registration cancelled before approval | Owner cancels; slot released immediately and atomically; audit entry | Accepted (D-07) |
| Approved registration cancelled before the event starts | Slot released in the same transaction; ticket revoked | Accepted (D-07) |
| Approved registration cancelled after the event starts | Ticket revoked; slot not reallocated during play; no score removed | Accepted (D-07) |
| Stale reservation (72-hour window) | Status `EXPIRED`; expiry job releases the slot atomically, revokes any ticket and notifies the applicant | Accepted (D-07) |
| Administrator extension | Explicitly authorised, reason-recorded, audited, bounded to 48 hours for exceptional verification delays | Accepted (D-07) |
| Administrator changes an allocation mid-flow | Serialised on the allocation row. Raising a limit is allowed and audited. Lowering below reserved is refused unless forced with reason; no automatic eviction | Confirmed behaviour of the rule |
| Administrator approves after capacity has changed | Capacity cannot have decreased below reserved without an eviction, so approval of an existing `SLOT_RESERVED`/`UNDER_REVIEW` application does not need a new seat. If the reservation lapsed (`EXPIRED`), the decision endpoint re-checks and returns `409 NOT_IN_REVIEW`; the applicant may re-apply while registration is open, subject to capacity | Confirmed |
| Applicant's reservation lapsed during review | Reviewer sees the lapsed state before deciding; decision endpoint refuses with `409`; only an extension granted before expiry prevents lapse | Confirmed |
| Two approvals of the same registration | Row lock: one wins, the other gets `409 ALREADY_DECIDED` | Confirmed |
| University deactivated with reservations | Refused by the service | Confirmed |
| Applicant has competitor registration rejected, then wants guest | Allowed as a new registration while registration is open and capacity exists (reapplication is allowed per D-07) | Accepted (D-07) |
| Event moves to `REGISTRATION_CLOSED` | New submissions refused; review of existing applications continues; reapplication is not possible while closed | Confirmed |
| Email delivery fails | Registration stays; notification retried or admin resends | Confirmed |
| Person without a university | Not defined — open decision D-16; do not assume a path | **Open (D-16)** |

**What is not decided (do not assume):**

- D-16: how a person without a university registers. D-05 and D-07 are accepted.

---

## 8. Capacity and counter invariants

| Invariant | Enforced by |
|---|---|
| `reserved <= limit` when limit is finite | DB check constraint + conditional update |
| Every holding registration counted once | Transaction: status change + counter change together (INT-18) |
| Release never below zero | Conditional decrement + check constraint |
| Competitor and guest counters independent | Separate columns and conditions |
| Counter equals count of holding registrations | Reconciliation check (INT-17) |

Holding statuses: `SLOT_RESERVED`, `UNDER_REVIEW`, `APPROVED`. Released statuses: `REJECTED`, `CANCELLED`, `EXPIRED`. `DRAFT` and `SUBMITTED` hold nothing.

---

## 9. Verification checklist

| Test | Group |
|---|---|
| Two concurrent submissions for last seat → one 201, one capacity flow | RQ |
| 72-hour expiry job releases `SLOT_RESERVED`/`UNDER_REVIEW` atomically, revokes ticket, notifies applicant | RQ |
| 48-hour extension is audited, requires a reason, and is bounded | RQ / AZ |
| Cancellation after approval before start releases slot; after start does not reallocate | RQ |
| Guest capacity unlimited never blocks | RQ |
| Limit reduction below reserved refused / forced with audit | RQ |
| Duplicate registration for the same event refused | RQ |
| Duplicate registration number refused | RQ |
| Approval creates ticket in same transaction | Registration tests |
| Rejection releases slot and revokes ticket | Registration tests |
| Self-decision refused | AZ |
| Decision without `registration.decide` refused | AZ |
| Guest path offered only when guest capacity exists | RQ |
| Both-full message includes contact route | RQ |

---

## Related documents

- [Registration and verification](../modules/REGISTRATION_AND_VERIFICATION.md)
- [University allocations](../modules/UNIVERSITY_ALLOCATIONS.md)
- [Tickets and check-in](TICKET_AND_CHECKIN_FLOW.md)
- [Data integrity rules](../database/DATA_INTEGRITY_RULES.md)
- [API specification: registrations](../api/API_SPECIFICATION.md)
