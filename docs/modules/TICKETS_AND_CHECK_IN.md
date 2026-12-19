# Tickets and Check-In — KIUT Cyber CTF

Owns: event tickets, QR rendering, ticket validation states, and single-use venue check-in.

---

## 1. Purpose

Every approved attendee — competitor or guest — is eligible for one event ticket. The ticket is the venue admission credential: it identifies an approved attendee at the door, without exposing personal data and without being forgeable.

## 2. Ticket lifecycle

```mermaid
stateDiagram-v2
    [*] --> ISSUED: registration approved
    ISSUED --> VALID: attendee views it
    VALID --> CHECKED_IN: successful check-in at the venue
    ISSUED --> REVOKED: administrator revokes (ticket.manage)
    VALID --> REVOKED: administrator revokes (ticket.manage)
    REVOKED --> ISSUED: replacement ticket created with replacement_of_id
    CHECKED_IN --> [*]
    REVOKED --> [*]
```

| State | Meaning | Admissible at the door |
|---|---|---|
| `ISSUED` | Created, not yet displayed | Yes |
| `VALID` | Active and usable | Yes |
| `CHECKED_IN` | Used once | No |
| `REVOKED` | Cancelled by an administrator or by a cancelled registration | No |
| `INVALID` | **Validation result only, not a stored ticket state**: the reference does not resolve, or the registration is not approved | No |

`ISSUED` and `VALID` are operationally the same. The distinction exists so the UI can show "your ticket is ready" before first display.

A stored ticket row moves only between `ISSUED`, `VALID`, `CHECKED_IN` and `REVOKED`. `INVALID` is never written as a ticket status and no transition targets it; at the door it describes a scanned reference that cannot be resolved or whose registration is not approved, and the refusal is recorded as a check-in attempt with outcome `INVALID`. This keeps the persisted state set consistent with the partial unique index on active tickets (INT-61) and with check-in results.

## 3. Ticket content

| Part | Contains |
|---|---|
| Reference | A random, unguessable identifier (for example 128 bits encoded in a URL-safe string) |
| Signed component | Optional but recommended: a server-side signature or HMAC over the reference and event, so an obvious forgery is rejected before a database lookup |
| Display data | Attendee display name, audience (competitor or guest), university name, event name and date |
| QR payload | **Only** the reference (plus the signed component if used) |

Never in the QR payload: email, phone number, university registration number, national identifiers, the attendee's name as a claim, a role claim the server would trust, or any document reference.

The QR is an opaque pointer. The server resolves it and decides everything else. The ticket QR is not an identity document and must not be treated as one at the venue; the operator sees the resolved attendee name.

## 4. Validation state model

```mermaid
flowchart TD
    A[Scanned reference] --> B{Resolves to a ticket?}
    B -->|No| X[INVALID: not found]
    B -->|Yes| C{Registration approved?}
    C -->|No| Y[REJECTED_REGISTRATION]
    C -->|Yes| D{Ticket revoked?}
    D -->|Yes| Z[REVOKED]
    D -->|No| E{Already checked in?}
    E -->|Yes| W[ALREADY_CHECKED_IN<br/>show original timestamp]
    E -->|No| F{Event in a check-in window?}
    F -->|No| V[CHECKIN_CLOSED]
    F -->|Yes| G[Accept: mark CHECKED_IN<br/>record timestamp and operator]
```

| Result | Operator sees | Attendee impact |
|---|---|---|
| Valid | Green, display name, audience, university | Admitted |
| Already checked in | Amber, display name, original time, original operator | Directed to support; not admitted twice |
| Revoked | Red, display name if known, reason category | Directed to the registration desk |
| Registration not approved | Red, no personal detail beyond the name if already known | Directed to the registration desk |
| Invalid reference | Red, no personal detail | Directed to the registration desk |
| Check-in closed | Grey, window information | Directed to support |

The distinction matters: "invalid" and "already used" produce very different conversations at the door.

## 5. Check-in endpoint

`POST /api/v1/checkin/validate`

| Aspect | Rule |
|---|---|
| Auth | Authenticated operator with `checkin.perform` |
| Input | `{ "reference": "<string>" }` only |
| Rate limit | Per operator; failed attempts recorded |
| Idempotency | A repeated scan returns `ALREADY_CHECKED_IN` with the original time, never a second success |
| Atomicity | A conditional update sets `checked_in_at` only where it is `NULL`; the affected row count decides success |
| Audit | Every successful check-in is recorded with operator, timestamp and event. Failures are recorded too. |

The single-use guarantee is enforced by a partial unique index and a conditional update, not by a read-then-write in application code.

## 6. Issuance and reissue (D-11 accepted)

| Trigger | Behaviour |
|---|---|
| Registration approved | Ticket created in the same transaction as the approval; the notification email is sent after commit |
| Registration rejected, cancelled or expired | Existing ticket revoked in the same transaction (D-07) |
| Normal reissue (ticket not checked in) | Revoke-first replacement: validate authorisation (`ticket.manage`), revoke the old ticket, create the replacement with a new reference and `replacement_of_id`, commit atomically. Never reactivate an old QR token |

One active ticket per attendee per event, enforced by a partial unique index. Replacements are recorded with `replacement_of_id` so history is intact.

### 6.1 Reissue and checked-in ticket correction (D-11 accepted)

- **Normal reissue** is permitted only when the original ticket has **not** been checked in. Steps: (1) validate authorisation; (2) revoke the old ticket; (3) create the replacement ticket with `replacement_of_id`; (4) commit atomically. The old QR token is never reactivated.
- A ticket in state `CHECKED_IN` **cannot** use the normal reissue workflow.
- **Correction after check-in** requires: explicit Super Administrator authorization; a mandatory reason; a second authorised administrator's approval (the requester cannot approve their own request); full audit history; and preservation of the original check-in record. The correction does not erase the check-in history.

## 7. Operator experience

The check-in screen is used on a phone, standing up, with a queue waiting.

| Requirement | Detail |
|---|---|
| Speed | One large scan control; the result is readable at arm's length |
| Colour plus text | Never colour alone; state is named in words |
| Offline tolerance | If the network drops, show a clear "cannot validate now" state. Do not queue an optimistic success. |
| Manual fallback | A reference can be typed when a QR cannot be scanned |
| No data entry | The operator only scans or looks up; they cannot mark attendance without a valid ticket |
| Privacy | The screen shows the attendee name and audience only, not contact data |

Optional but recommended for a busy door: a duplicate-scan cooldown that shows the same result instead of re-querying.

## 8. Security requirements

| Threat | Mitigation |
|---|---|
| Guessing ticket references | Long random reference; rate limits on validation; failed attempts logged |
| Forging a QR | Reference is opaque and validated server-side; optional HMAC rejects obvious forgeries before lookup |
| Personal data in the QR | Payload carries only the reference |
| Screenshot sharing | A ticket is not a secret and cannot be fully protected. Rely on single use and on the identity check at the door where the event requires it. |
| Operator abuse | Every check-in is attributed to an operator; anomalies are reported |
| Replay of a check-in request | Conditional update makes a second success impossible |
| Enumerating tickets by ID | Ticket lookups by sequential id are not exposed to operators; only reference lookups |

## 9. Relationship with registration

A ticket is not a separate approval. Its validity is derived from the registration:

| Registration status | Ticket behaviour |
|---|---|
| `APPROVED` | Ticket `VALID` |
| `REJECTED`, `CANCELLED`, `EXPIRED` | Ticket `REVOKED` automatically |
| Later re-approved | A new ticket is issued |

This is why tickets belong to the `registrations` application: the validity rule lives with the registration status, in one place.

## 10. Edge cases

| Case | Behaviour |
|---|---|
| Attendee scans twice in a row | Second response is `ALREADY_CHECKED_IN` with the original time; no state change |
| Two operators scan the same ticket at the same moment | One succeeds; the other gets `ALREADY_CHECKED_IN` |
| Attendee's phone is dead | Manual lookup by name requires `checkin.perform` and is audited as a manual admission |
| Ticket for another event | Refused with a clear reason |
| Attendee arrives with a competitor ticket but registered as a guest | Show the actual role; admission is at the operator's discretion per event policy |
| Check-in attempted during `REGISTRATION_OPEN` | Refused unless an explicit check-in window is open |
| Event is closed but the venue still needs the record | The check-in window is configuration, not tied only to `ACTIVE` |

## Accepted decision

| ID | Topic | Status |
|---|---|---|
| D-11 | Revoke-first replacement with `replacement_of_id`; normal reissue only for a ticket not checked in; checked-in ticket correction requires Super Administrator authorization, mandatory reason, second authorised administrator approval, full audit and preserved check-in record | Accepted |

No open decision applies to this module.

## Related documents

- [Registration and verification](REGISTRATION_AND_VERIFICATION.md)
- [Database design](../architecture/DATABASE_DESIGN.md)
- [User flows](../product/USER_FLOWS.md) §5
- [Data protection](../security/DATA_PROTECTION.md)
