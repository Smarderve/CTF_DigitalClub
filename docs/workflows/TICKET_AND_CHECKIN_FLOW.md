# Ticket and Check-In Flow — KIUT Cyber CTF

From ticket issuance to venue validation. Ticket rules live in [TICKETS_AND_CHECK_IN.md](../modules/TICKETS_AND_CHECK_IN.md).

**Status:** approved design. Revocation and reissue policy is D-11 (accepted, 2026-12-15): revoke-first replacement; checked-in ticket correction requires Super Administrator authorization, mandatory reason, a second authorised administrator's approval, full audit history and preservation of the original check-in record.

---

## 1. Ticket issuance

```mermaid
sequenceDiagram
    participant A as Approver
    participant REG as registrations
    participant DB as PostgreSQL
    A->>REG: decide_registration(APPROVED)
    REG->>DB: BEGIN
    REG->>DB: UPDATE registration status = APPROVED
    REG->>REG: generate reference = random 128-bit URL-safe string
    REG->>DB: INSERT ticket (status ISSUED, event, registration, reference, issued_at)
    REG->>DB: INSERT audit entry
    REG->>DB: COMMIT
    Note over REG: notification email queued after commit
```

Rules:

- One active ticket per approved registration: partial unique index on `(event_id, registration_id)` where status in (`ISSUED`, `VALID`, `CHECKED_IN`).
- The ticket is created **in the same transaction** as the approval. A failure rolls back both.
- The reference is random and unguessable (≥ 128 bits, URL-safe encoding). An optional HMAC signature over `reference + event` lets an obvious forgery be rejected before a database lookup.
- The attendee sees the ticket at `GET /api/v1/me/ticket`; the first view may set status `VALID`. `ISSUED` and `VALID` are both admissible; the distinction is informational.
- On rejection, cancellation or expiry of the registration, any active ticket is set to `REVOKED` in the same transaction.

---

## 2. QR content boundary

```text
QR payload = ticket reference                 (required)
           + optional HMAC signature          (recommended)

Never in the QR:
  name, email, phone, registration number, national id,
  role claim trusted by the server, document reference,
  sequential ticket id, session or API token
```

The QR is an opaque pointer. The server resolves it to the ticket and derives everything (attendee name, audience, status) from the database. A photographed or copied QR is not an identity proof; single-use check-in and, where required, a door identity check are the controls.

---

## 3. Validation and check-in

```mermaid
sequenceDiagram
    participant O as Operator device (checkin.perform)
    participant API as API
    participant REG as registrations
    participant DB as PostgreSQL
    O->>API: POST /api/v1/checkin/validate {reference}
    API->>API: authenticated? MFA? permission checkin.perform? rate limit?
    API->>REG: check_in_ticket(actor, reference)
    REG->>DB: SELECT ticket JOIN registration BY reference
    alt reference unknown
        REG->>DB: INSERT CheckIn outcome=NOT_FOUND (no ticket)
        REG-->>O: 200 { result: "NOT_FOUND" }
    else registration not APPROVED
        REG->>DB: INSERT CheckIn outcome=NOT_APPROVED
        REG-->>O: 200 { result: "NOT_APPROVED" }
    else ticket REVOKED or INVALID
        REG->>DB: INSERT CheckIn outcome=REVOKED
        REG-->>O: 200 { result: "REVOKED" }
    else check-in window closed
        REG->>DB: INSERT CheckIn outcome=CHECKIN_CLOSED
        REG-->>O: 200 { result: "CHECKIN_CLOSED" }
    else active ticket
        REG->>DB: BEGIN
        REG->>DB: UPDATE tickets SET status='CHECKED_IN', checked_in_at=now(), checked_in_by=operator WHERE id=? AND status IN ('ISSUED','VALID') AND checked_in_at IS NULL
        alt 1 row updated
            REG->>DB: INSERT CheckIn outcome=SUCCESS (operator, timestamp)
            REG->>DB: COMMIT
            REG-->>O: 200 { result: "VALID", attendee: {display_name, audience, university}, checked_in_at }
        else 0 rows (race lost)
            REG->>DB: ROLLBACK
            REG-->>O: 200 { result: "ALREADY_CHECKED_IN", original_checked_in_at, original_operator }
        end
    end
```

Response rules:

- Completed validations always return `200` with a `result` value; transport failures use the normal error envelope (`401`, `403`, `429`).
- `VALID` shows "ADMIT", `ALREADY_CHECKED_IN` shows the original time and operator, `REVOKED`/`NOT_APPROVED`/`NOT_FOUND` show the registration desk instruction, `CHECKIN_CLOSED` shows the window.
- The response never includes email, phone, student number or documents.
- Every attempt — success or refusal — is recorded in `check_ins` with outcome, operator (where authenticated) and timestamp.

---

## 4. Concurrency and duplicate prevention

```mermaid
sequenceDiagram
    participant O1 as Operator 1
    participant O2 as Operator 2
    participant DB as PostgreSQL
    O1->>DB: BEGIN; UPDATE tickets ... WHERE reference=:ref AND checked_in_at IS NULL
    DB-->>O1: 1 row (locked)
    O2->>DB: same UPDATE (waits)
    O1->>DB: INSERT CheckIn SUCCESS; COMMIT
    O2->>DB: UPDATE re-evaluates WHERE against committed row
    DB-->>O2: 0 rows
    O2->>DB: INSERT CheckIn ALREADY_CHECKED_IN; COMMIT
    O2-->>O2: show ALREADY_CHECKED_IN with original time
```

Backstops:

- Partial unique index on `check_ins(ticket_id)` where `outcome = 'SUCCESS'` makes a second successful check-in impossible even if the conditional update were wrong.
- A duplicate scan by the same operator within a short window may return the cached result instead of re-querying (recommended UI behaviour); the database result is unchanged.

---

## 5. Manual lookup and manual admission

- `GET /api/v1/checkin/lookup?reference=...` or `?query=...` with `checkin.perform` helps when a QR cannot be scanned. It returns minimal attendee info and ticket reference/status; it does **not** admit anyone.
- Every lookup is audited.
- No endpoint marks attendance without a valid ticket reference. A manual admission without a ticket reference is not part of this design; if the organisers need it, it must be a separate, audited administrative action approved in a decision record.
- If the attendee's phone is dead, the registration desk can find the ticket reference through the lookup (by name/student id) and the operator validates that reference normally.

---

## 6. Revocation, reissue and registration changes

| Event | Ticket effect | Status |
|---|---|---|
| Registration approved | Ticket issued (`ISSUED`) | Confirmed |
| Registration rejected / cancelled / expired | Active ticket set `REVOKED` automatically in the same transaction | Confirmed |
| Re-approval after reversal | New ticket issued | Confirmed |
| Administrative revoke | `ticket.manage`, mandatory reason, ticket `REVOKED`, audited | Accepted |
| Normal administrative reissue (ticket not checked in) | Same transaction: validate authorisation (`ticket.manage`); old ticket set `REVOKED` **first**; new ticket row inserted with new reference and `replacement_of_id`; old check-in history kept. Revoking first keeps the partial unique index on active `(event, registration)` satisfied (INT-61/INT-67). Never reactivate an old QR token | Accepted (D-11) |
| Reissue of a checked-in ticket | Normal reissue refused. Correction after check-in requires explicit Super Administrator authorization, a mandatory reason, a second authorised administrator's approval (requester cannot approve own request), full audit history and preservation of the original check-in record | Accepted (D-11) |

---

## 7. Security threats covered

| Threat | Control |
|---|---|
| Forged QR | Opaque random reference validated server-side; optional HMAC rejects obvious forgeries before lookup |
| Guessing references | 128-bit random; rate limit per operator; failed attempts logged |
| Replayed or duplicate check-in | Conditional update + partial unique index → one success |
| Ticket for rejected registration | Validity derived from registration status; ticket revoked on rejection |
| Unauthorised check-in | `checkin.perform` permission + MFA for administrators; operator recorded on every check-in |
| Personal data in QR | Payload limited to reference (+ signature) |
| Enumerating tickets by id | Operators never use sequential ids; only reference lookup |
| QR shared on social media | Accepted residual risk; single use and optional door identity check |

---

## 8. Failure cases

| Situation | Behaviour |
|---|---|
| Network drops at the door | Clear "cannot validate now" state; no optimistic admission; operator retries when network returns |
| Event check-in window not open | `CHECKIN_CLOSED`; the window is event configuration |
| Ticket for another event | Reference resolves to another event → treated as `NOT_FOUND` for this event's operator (no cross-event data) |
| Two operators scan at the same moment | One `VALID`, one `ALREADY_CHECKED_IN` |
| Attendee arrives with competitor ticket but registered as guest | Shows actual audience; admission policy is the operator's per event rules |
| Database restore after check-ins | Must not silently reset check-in state; documented operational decision ([DATA_PROTECTION.md](../security/DATA_PROTECTION.md)) |

---

## 9. Verification checklist

| Test | Group |
|---|---|
| Issue ticket in approval transaction | Registration / TK |
| QR payload contains only reference (+ signature) | TK |
| Valid ticket → check-in success with operator and timestamp | TK |
| Second scan → `ALREADY_CHECKED_IN` with original time; no second booking | TK |
| Two concurrent scans → one success | TK |
| Ticket for rejected/cancelled registration refused | TK |
| Revoked ticket refused | TK |
| Unknown reference returns `NOT_FOUND` with no personal data | TK |
| Operator without `checkin.perform` refused | TK / AZ |
| Check-in outside window refused | TK |
| Normal reissue revokes old ticket first, then creates new ticket with `replacement_of_id`; old token never reactivated | TK |
| Checked-in ticket correction requires Super Administrator authorization, reason and second approver; original check-in record preserved | TK / AZ |

---

## Related documents

- [Tickets and check-in](../modules/TICKETS_AND_CHECK_IN.md)
- [Registration architecture](REGISTRATION_ARCHITECTURE.md)
- [Data integrity rules](../database/DATA_INTEGRITY_RULES.md) INT-60 to INT-67
- [API specification: tickets and check-in](../api/API_SPECIFICATION.md) §11
