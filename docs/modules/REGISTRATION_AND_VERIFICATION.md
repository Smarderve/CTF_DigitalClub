# Registration and Verification — KIUT Cyber CTF

Owns: event applications, the hybrid approval process, identity verification, ticket issuance on approval.

Capacity arithmetic lives in [UNIVERSITY_ALLOCATIONS.md](UNIVERSITY_ALLOCATIONS.md). This document defines the workflow and the states.

---

## 1. Model

Registration is **event-specific**. A user registers for one event, in one audience, at one university.

| Audience | Purpose | Key data |
|---|---|---|
| Competitor | Participates in the competition | Competitor fields plus verification data |
| Guest | Attends and observes | Minimal attendee fields |

A user has at most one registration per event. Switching audience is not a silent mutation: a competitor whose registration is rejected may submit a guest application in a new registration, subject to D-07.

## 2. Competitor fields

### Required

| Field | Notes |
|---|---|
| Full name | As shown on the student identification |
| Email address | Account identity; verified before competing |
| Password | Chosen by the applicant; Argon2id stored |
| University | Selected from participating universities |
| University registration number | Competitor only; unique per event and university |
| College or department | Free text from a configured list where available |
| Year or programme | Enough to confirm enrolment |
| Student identification | Student ID number and, where the event requires it, an uploaded document |

### Optional or conditional

| Field | Condition |
|---|---|
| Contact phone | Only if the event needs on-site contact. Document why. |
| Uploaded identification document | Required when the event configuration enables it |
| Display name | Defaults to full name; public display rules in D-13 |
| Accessibility or dietary needs | Only if the physical event needs it |
| Consent to data processing | Required; wording approved by the club |

### Explicitly not collected

Home address, national ID number, date of birth, financial data, social media handles, and anything that is not needed to verify enrolment and run the event. Collecting unnecessary personal data increases risk without benefit. See [DATA_PROTECTION.md](../security/DATA_PROTECTION.md).

**The exact final field list is open (D-05).** The list above is a working proposal.

## 3. Guest fields

| Field | Notes |
|---|---|
| Full name | Required |
| Email address | Required |
| Password | Required |
| University | Required for allocation, or "external" if the event allows it |
| Student or affiliation details | Only if needed to verify attendance |
| Reason for attending | Optional, for event planning |

Guests are not required to submit a university registration number or an identification document unless the venue requires identification for access.

## 4. Registration flow

```mermaid
flowchart TD
    A[Start application] --> B{Competitor or guest}
    B -->|Competitor| C[Complete competitor form]
    B -->|Guest| D[Complete guest form]
    C --> E[Server validates fields and uniqueness]
    D --> E
    E -->|Invalid| F[Return field errors]
    F --> C
    E -->|Valid| G[Atomic capacity reservation]
    G -->|Reserved| H[Create account PENDING_VERIFICATION<br/>register status UNDER_REVIEW]
    G -->|No competitor capacity| I{Guest capacity available?}
    I -->|Yes| J[Offer guest registration with data carried over]
    J --> D
    I -->|No| K[Inform applicant: no seats,<br/>contact KIUT Digital Club]
    H --> L[Send verification email]
    L --> M[Applicant verifies email]
    M --> N[Administrator review queue]
    N --> O{Decision}
    O -->|Approve| P[status APPROVED, ticket issued,<br/>notification sent, account ACTIVE<br/>after email verification or admin force]
    O -->|Reject| Q[status REJECTED, seat released,<br/>reason recorded and shown]
```

## 5. Reservation timing

A seat is held **at submission**, before review, not at approval. Reasons:

1. Review can take hours or days. If seats were only taken at approval, many more applicants would be led to believe they had a place.
2. It makes the queue honest: the number of pending applications is visible against remaining capacity.
3. It makes overselling impossible if reservation is atomic.

Consequence: stale applications consume seats. Expiry and cancellation rules are therefore required, not optional. **Open decision D-07.**

## 6. States

| Status | Meaning | Holds a seat | Participant capabilities |
|---|---|---|---|
| `DRAFT` | Started but not submitted | No | No |
| `SUBMITTED` | Received, capacity check in progress | Transient | No |
| `SLOT_RESERVED` | Seat held, awaiting review queue | Yes | No |
| `UNDER_REVIEW` | Being reviewed | Yes | No |
| `APPROVED` | Approved by an administrator | Yes | Yes |
| `REJECTED` | Declined | No | No |
| `CANCELLED` | Withdrawn by the applicant | No | No |
| `EXPIRED` | Review window passed without a decision (D-07) | No | No |

Transitions and their guards are in [DATABASE_DESIGN.md](../architecture/DATABASE_DESIGN.md) §6.

## 7. Verification

Verification is recorded separately from the decision, so that the person who checks a document need not be the person who approves.

| Verification type | What it confirms |
|---|---|
| `DOCUMENT` | The uploaded identification matches the submitted name and university |
| `IDENTITY` | The applicant is a real enrolled student at the stated university |
| `UNIVERSITY_ENROLMENT` | The registration number exists in the university's records (manual or future integration) |

Each verification records: type, outcome, notes, verifier, timestamp.

An administrator may approve without a document verification only if the event configuration marks verification as optional. The decision screen must say clearly which verifications are missing.

## 8. Decision rules

| Rule | Requirement |
|---|---|
| Permission | `registration.decide`. A verifier with only `registration.review` cannot decide. |
| Reason | Required on rejection, and shown to the applicant. Optional but recommended on approval. |
| Idempotency | A decision on an already-decided registration is refused with `409`, unless an authorised override is used with an audit reason. |
| Self-decision | No administrator may decide their own registration. |
| Batch actions | Allowed for approval only, with a confirmation that lists every affected registration. |
| Effects of approval | Status changes to `APPROVED`, ticket issued, notification sent, audit entry written. All in one transaction, with the notification queued after commit. Approval **does not** activate the account: the account becomes `ACTIVE` when the owner verifies the email, or when an administrator with `participant.manage` force-activates after an identity check (audited). |
| Effects of rejection | Status changes, seat released atomically, ticket invalidated if one existed, notification with reason, audit entry. |

## 9. Capacity interaction

| Situation | Behaviour |
|---|---|
| Competitor seats full at submission | Refuse the competitor application; offer guest registration when guest capacity exists |
| Both audiences full | Explain the situation and give the KIUT Digital Club contact route. Never a silent refusal. |
| Capacity reduced below reservations by an administrator | Refuse the change, or require a forced override with an audit reason |
| Approved competitor cancels | Seat released, ticket revoked, capabilities removed |
| Rejected application appeals | A new application may be allowed if capacity exists; the old record stays for history |

## 10. Notifications

| Event | Notify | Content |
|---|---|---|
| Application received | Applicant | Reference, what happens next, expected timeline |
| Email verification | Applicant | Verification link |
| Approved | Applicant | Approval, what they can do, ticket link |
| Rejected | Applicant | Decision and reason, contact route |
| Seat released by expiry | Applicant | Notice that the reservation lapsed and how to retry |
| Event reminder | Approved attendees | Start time, venue, check-in instructions |

Emails are sent after the transaction commits. A failed email must not roll back a registration. Delivery may move to a background worker if volume justifies it.

## 11. Abuse controls

| Risk | Control |
|---|---|
| Mass registration attempts | Per-IP rate limits, duplicate detection by email and by registration number |
| Duplicate identity | Unique (event, university registration number) for competitors |
| Fake applications blocking seats | Expiry window (D-07), review queue priority, ability to reject quickly |
| Document upload abuse | Type and size limits, private storage, malware scanning where available |
| Enumeration of applicant data | No public endpoint exposes applicant data |

## 12. Open decisions

| ID | Topic |
|---|---|
| D-05 | Exact registration fields and identification verification requirements |
| D-07 | Cancellation rules, slot-release timing, expiry of stale reservations |

## Related documents

- [University allocations](UNIVERSITY_ALLOCATIONS.md)
- [User flows](../product/USER_FLOWS.md)
- [Data protection](../security/DATA_PROTECTION.md)
- [Tickets and check-in](TICKETS_AND_CHECK_IN.md)
