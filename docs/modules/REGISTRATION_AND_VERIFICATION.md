# Registration and Verification — KIUT Cyber CTF

Owns: event applications, the hybrid approval process, identity verification, ticket issuance on approval, cancellation/expiry of reservations.

Capacity arithmetic lives in [UNIVERSITY_ALLOCATIONS.md](UNIVERSITY_ALLOCATIONS.md). This document defines the workflow and the states.

---

## 1. Model

Registration is **event-specific**. A user registers for one event, in one audience, at one university.

| Audience | Purpose | Key data |
|---|---|---|
| Competitor | Participates in the competition | Reduced competitor fields plus verification data |
| Guest | Attends and observes | Reduced attendee fields |

A user has at most one active registration per event. Switching audience is not a silent mutation: a competitor whose registration is rejected, cancelled or expired may submit a guest application (or reapply) while registration remains open, subject to capacity (D-07). A released slot is available to other eligible applicants.

## 2. Competitor fields (D-05 accepted)

### Required

| Field | Notes |
|---|---|
| Full name | As shown on the student identification |
| Email address | Account identity; verified before competing |
| Password | Chosen by the applicant; Argon2id stored |
| University | Selected from participating universities |
| Student ID or registration number | Unique per event and university |
| Required consent | Data-processing consent; wording approved by the club |

### Optional or conditional

| Field | Condition |
|---|---|
| Uploaded identification document | Only when the event specifically requires it (D-05) |
| Display name | Defaults to full name; changeable; public display rules in D-13 |

### Explicitly not collected by default (D-05)

College or faculty, department, year of study, academic programme, phone number. Home address, national ID number, date of birth, financial data and social media handles are also not collected. Identity documents may only be requested when an event specifically requires them.

### 2.2 Person without a university

D-05 requires a university for competitor and guest registration, and the allocation model is per university. **How a person who is not a student or member of a participating university registers is not defined.** This is open decision **D-16** in [DECISION_REGISTER.md](../planning/DECISION_REGISTER.md) §3. Do not invent an external or university-less path; keep the D-05 fields until the owner decides.

## 3. Guest fields (D-05 accepted)

| Field | Notes |
|---|---|
| Full name | Required |
| Email address | Required |
| Password | Required |
| University | Required (subject to D-16 for persons without a university) |
| Required consent | Required |

Guests do not provide a university registration number or an identity document unless the event specifically requires identification for access. No phone, college, department, year or programme fields.

## 4. Registration flow

```mermaid
flowchart TD
    A[Start application] --> B{Competitor or guest}
    B -->|Competitor| C[Fill competitor form: name, email, password, university, student ID/registration number, consent]
    B -->|Guest| D[Fill guest form: name, email, password, university, consent]
    C --> E[Server validates fields and uniqueness]
    D --> E
    E -->|Invalid| F[Return field errors]
    F --> C
    E -->|Valid| G[Atomic capacity reservation]
    G -->|Reserved| H[status SLOT_RESERVED / UNDER_REVIEW<br/>review window starts: 72 hours]
    G -->|No competitor capacity| I{Guest capacity available?}
    I -->|Yes| J[Offer guest registration with data carried over]
    J --> D
    I -->|No| K[Inform applicant: no seats, contact KIUT Digital Club]
    H --> L[Send verification email]
    L --> M[Applicant verifies email]
    M --> N[Administrator review queue]
    N --> O{Decision within 72 hours}
    O -->|Approve| P[status APPROVED, ticket issued, notification sent;
account ACTIVE after email verification or admin force-activate]
    O -->|Reject| Q[status REJECTED, slot released immediately,
reason recorded and shown]
    O -->|No decision| R[status EXPIRED, slot released by expiry job,
applicant notified]
```

## 5. Reservation timing

A seat is held **at submission**, before review, not at approval. Reasons:

1. Review can take hours or days. If seats were only taken at approval, more applicants would be led to believe they had a place.
2. It makes the queue honest: pending applications are visible against remaining capacity.
3. It makes overselling impossible if reservation is atomic.

Consequence: stale applications consume seats, so the expiry rule is mandatory. **D-07 is accepted:** the default review window is 72 hours and stale `SLOT_RESERVED` and `UNDER_REVIEW` reservations expire automatically.

## 6. States

| Status | Meaning | Holds a seat | Participant capabilities |
|---|---|---|---|
| `DRAFT` | Started but not submitted | No | No |
| `SUBMITTED` | Received, capacity check in progress | Transient | No |
| `SLOT_RESERVED` | Seat held, awaiting review queue (review window running) | Yes | No |
| `UNDER_REVIEW` | Being reviewed (review window running) | Yes | No |
| `APPROVED` | Approved by an administrator | Yes | Yes |
| `REJECTED` | Declined | No | No |
| `CANCELLED` | Withdrawn by the applicant | No | No |
| `EXPIRED` | Review window passed without a decision or extension | No | No |

Transitions and their guards are in [DATABASE_DESIGN.md](../architecture/DATABASE_DESIGN.md) §6.

### 6.1 Review window and expiry (D-07 accepted)

- Default review window: **72 hours** from reservation.
- The scheduled job `release_stale_reservations` moves stale `SLOT_RESERVED` and `UNDER_REVIEW` registrations to `EXPIRED`, releases the slot atomically, revokes any active ticket and notifies the applicant.
- An authorised administrator may extend a reservation once by a bounded **48-hour** extension for exceptional verification delays. The extension requires a reason and is audited. The expiry job honours the extended deadline.
- If a reservation lapses while an administrator is reviewing it, the reviewer is told the reservation expired before the decision is applied; the decision endpoint re-checks the reservation.

### 6.2 Release behaviour (D-07 accepted)

| Event | Slot | Ticket | Notes |
|---|---|---|---|
| Applicant cancels before approval | Released immediately | None | Reapplication allowed while registration remains open, subject to capacity. |
| Rejected | Released immediately | Any active ticket `REVOKED` | Reason shown to the applicant. |
| Expired (72-hour window or extended deadline) | Released automatically by the expiry job | Any active ticket `REVOKED` | Applicant notified with the reason. |
| Approved cancellation before the event starts | Released in the same transaction | `REVOKED` | The seat can be offered again; audit entry. |
| Approved cancellation after the event starts | Not released (no reallocation during play) | `REVOKED` | No score removed; account remains for history. |

Slot allocation and release are atomic and prevent oversubscription under concurrent requests (see [UNIVERSITY_ALLOCATIONS.md](UNIVERSITY_ALLOCATIONS.md)).

## 7. Verification

Verification is recorded separately from the decision, so the person who checks a document need not be the person who approves (separate `registration.review` and `registration.decide` responsibilities, D-10).

| Verification type | What it confirms |
|---|---|
| `DOCUMENT` | The uploaded identification (if the event requires one) matches the submitted name and university |
| `IDENTITY` | The applicant is a real enrolled student at the stated university |
| `UNIVERSITY_ENROLMENT` | The registration number exists in the university's records (manual or future integration) |

Each verification records: type, outcome, notes, verifier, timestamp.

An administrator may approve without a document verification when the event configuration does not require a document. The decision screen must say clearly which verifications are missing.

## 8. Decision rules

| Rule | Requirement |
|---|---|
| Permission | `registration.decide`. A verifier with only `registration.review` cannot decide. |
| Reason | Required on rejection, and shown to the applicant. Optional but recommended on approval. |
| Idempotency | A decision on an already-decided registration is refused with `409`, unless an authorised override is used with an audit reason. |
| Self-decision | No administrator may decide their own registration. |
| Batch actions | Allowed for approval only, with a confirmation that lists every affected registration. |
| Effects of approval | Status changes to `APPROVED`, ticket issued, notification sent, audit entry written. All in one transaction, with the notification queued after commit. Approval **does not** activate the account: the account becomes `ACTIVE` when the owner verifies the email, or when an administrator with `participant.manage` force-activates after an identity check (audited). |
| Effects of rejection | Status changes, seat released atomically, ticket revoked if one existed, notification with reason, audit entry. |

## 9. Capacity interaction

| Situation | Behaviour |
|---|---|
| Competitor seats full at submission | Refuse the competitor application; offer guest registration when guest capacity exists |
| Both audiences full | Explain the situation and give the KIUT Digital Club contact route. Never a silent refusal. |
| Capacity reduced below reservations by an administrator | Refuse the change, or require a forced override with an audit reason |
| Approved competitor cancels | Seat released (before the event starts) and ticket revoked; after the event starts only the ticket is revoked |
| Rejected, cancelled or expired application | Reapplication allowed while registration remains open, subject to capacity; the old record stays for history |
| Existing account email used in anonymous registration | `409 EMAIL_ACCOUNT_EXISTS`; log in and submit from the session without `password` |

## 10. Notifications

| Event | Notify | Content |
|---|---|---|
| Application received | Applicant | Reference, what happens next, 72-hour review window |
| Email verification | Applicant | Verification link |
| Approved | Applicant | Approval, what they can do, ticket link |
| Rejected | Applicant | Decision and reason, contact route |
| Expired | Applicant | Notice that the reservation lapsed and how to reapply while registration is open |
| Extended | Applicant | New deadline (when an administrator grants the 48-hour extension) |
| Event reminder | Approved attendees | Start time, venue, check-in instructions |

Emails are sent after the transaction commits. A failed email must not roll back a registration. Delivery may move to a background worker if volume justifies it.

## 11. Abuse controls

| Risk | Control |
|---|---|
| Mass registration attempts | Per-IP rate limits, duplicate detection by email and by registration number |
| Duplicate identity | Unique `(event, university registration number)` for competitors |
| Fake applications blocking seats | 72-hour expiry window (D-07), review queue priority, ability to reject quickly |
| Document upload abuse | Type and size limits, private storage, malware scanning where available; documents only when an event requires them (D-05) |
| Enumeration of applicant data | No public endpoint exposes applicant data |

## 12. Accepted decisions and open matters

| ID | Topic | Status |
|---|---|---|
| D-05 | Reduced registration fields; document only when the event requires it | Accepted |
| D-07 | 72-hour review window, automatic expiry, release rules, 48-hour audited extension | Accepted |
| D-16 | Registration of a person without a university | **Open** |

## Related documents

- [University allocations](UNIVERSITY_ALLOCATIONS.md)
- [User flows](../product/USER_FLOWS.md)
- [Data protection](../security/DATA_PROTECTION.md)
- [Tickets and check-in](TICKETS_AND_CHECK_IN.md)
