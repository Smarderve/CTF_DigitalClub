# User Flows — KIUT Cyber CTF

End-to-end flows with diagrams. Business rules live in the module documents; this document shows the sequence and the decision points.

---

## 1. Competitor registration and approval

```mermaid
flowchart TD
    A[Visitor opens registration] --> B{Choose audience}
    B -->|Competitor| C[Fill competitor form:<br/>full name, email, password, university,<br/>student ID / registration number, consent;<br/>document only if the event requires it]
    B -->|Guest| D[Fill guest form:<br/>full name, email, password,<br/>university, consent]
    C --> E[Server checks competitor capacity<br/>for the chosen university]
    E -->|Capacity available| F[Atomic slot reservation<br/>status = SLOT_RESERVED]
    E -->|Full| G{Guest capacity<br/>available?}
    G -->|Yes| H[Offer guest registration]
    H --> D
    G -->|No| I[Show message: no capacity,<br/>contact KIUT Digital Club]
    F --> J[status = UNDER_REVIEW]
    D --> K[Server checks guest capacity]
    K -->|Available| L[Atomic guest slot reservation]
    K -->|Not available| I
    L --> M[status = UNDER_REVIEW]
    J --> N[Administrator reviews application<br/>and identity document]
    M --> N
    N -->|Approved| O[status = APPROVED<br/>ticket issued<br/>account ACTIVE after email verification]
    N -->|Rejected| P[status = REJECTED<br/>slot released<br/>reason shown to applicant]
    O --> Q[Notification to applicant]
    P --> Q
```

### Rules

- The applicant never chooses to "skip" the capacity check.
- A slot is reserved **before** the review, so that the university cannot be oversold while applications wait.
- Review happens on a queue ordered by submission time, unless an administrator filters the queue.
- Approval issues the ticket. The account becomes `ACTIVE` when the applicant verifies the email (or an administrator force-activates with an audit entry); approval does not bypass email verification. Rejection releases the reservation.
- The applicant can log in and see the status at each step, but cannot use participant features until approval.
- Cancellation and expiry follow D-07: the default review window is 72 hours; stale `SLOT_RESERVED`/`UNDER_REVIEW` reservations expire automatically and release the slot; cancellation before approval or rejection releases immediately; approved cancellation before the event starts releases the slot and revokes the ticket; cancellation after the event starts revokes the ticket without reallocating the slot; reapplication is allowed while registration remains open, subject to capacity; an administrator extension is audited and bounded to 48 hours.

Related: [REGISTRATION_AND_VERIFICATION.md](../modules/REGISTRATION_AND_VERIFICATION.md), [UNIVERSITY_ALLOCATIONS.md](../modules/UNIVERSITY_ALLOCATIONS.md).

## 2. Login and session establishment

```mermaid
sequenceDiagram
    participant U as User
    participant SPA as React SPA
    participant API as Django API
    U->>SPA: email + password
    SPA->>API: POST /api/v1/auth/login
    API->>API: rate limit check, verify Argon2id hash
    alt credentials valid and account ACTIVE
        API->>API: create server-side session
        API-->>SPA: Set-Cookie (HttpOnly, Secure, SameSite) + user + event role
        SPA->>SPA: route to competitor, guest or admin home
    else invalid
        API-->>SPA: 401 with a generic message
        SPA-->>U: show error, no account enumeration
    end
```

D-02 is accepted: authentication uses Django server-side sessions with `HttpOnly`, `Secure`, `SameSite=Lax` (or stricter) cookies and CSRF protection on every state-changing request. No JWT is used. Every administrator login also requires MFA.

## 3. Competitor solve flow

```mermaid
sequenceDiagram
    participant C as Competitor
    participant SPA as SPA
    participant API as API
    participant DB as PostgreSQL
    C->>SPA: open challenge
    SPA->>API: GET /api/v1/challenges/{id}
    API->>API: role = COMPETITOR, registration APPROVED,<br/>event ACTIVE, challenge available
    API-->>SPA: description, attachments, hints, own solve state
    C->>SPA: submit flag
    SPA->>API: POST /api/v1/submissions {challenge_id, flag}
    API->>API: authenticate, check state and eligibility
    API->>DB: BEGIN
    API->>DB: optional lock challenge row
    API->>API: compare flag server-side
    alt correct and not already solved
        API->>DB: insert Solve (unique constraint)
        API->>DB: insert ScoreLedgerEntry with frozen points and scoring context
        API->>DB: assign first blood if first
        API->>DB: refresh leaderboard projection
        API->>DB: insert Submission (CORRECT)
        API->>DB: COMMIT
        API-->>SPA: 201 accepted, points, new total
        SPA->>SPA: update board
    else correct but already solved
        API->>DB: insert Submission (DUPLICATE)
        API->>DB: COMMIT
        API-->>SPA: already solved, no points
    else incorrect
        API->>DB: insert Submission (INCORRECT)
        API->>DB: COMMIT
        API-->>SPA: rejected
    end
```

Related: [SUBMISSION_AND_FLAG_VALIDATION.md](../modules/SUBMISSION_AND_FLAG_VALIDATION.md).

## 4. Guest spectator flow

```mermaid
flowchart LR
    A[Guest logs in] --> B[Guest dashboard]
    B --> C[Challenge catalogue:<br/>name, category, difficulty, points]
    B --> D[Leaderboard and solve activity]
    B --> E[First blood]
    B --> F[Announcements]
    B --> G[Own ticket]
    C --> H[Public statistics only]
    H --> D
    B -.attempts protected endpoint.-> X[403 Forbidden<br/>no protected content in the body]
```

The guest view must never contain description text, hint text, attachment links or flags in its API payload. If a field is not permitted, it is absent, not blank.

## 5. Venue check-in

```mermaid
sequenceDiagram
    participant G as Attendee
    participant OP as Venue operator
    participant API as API
    G->>OP: shows QR ticket
    OP->>API: POST /api/v1/checkin/validate {ticket_reference}
    API->>API: operator has checkin.perform
    API->>API: resolve ticket, verify event and signature
    alt valid, approved, not used
        API->>API: mark CHECKED_IN, record timestamp and operator
        API-->>OP: accept, attendee display name and role
    else already checked in
        API-->>OP: refuse, show original check-in time
    else revoked or invalid
        API-->>OP: refuse with reason
    end
```

Related: [TICKETS_AND_CHECK_IN.md](../modules/TICKETS_AND_CHECK_IN.md).

## 6. Administrator: create and publish a challenge

```mermaid
flowchart TD
    A[Create draft challenge] --> B[Set name, category, difficulty,<br/>description, delivery type]
    B --> C[Upload attachments]
    C --> D[Configure flag and matching rule]
    D --> E[Add optional hints]
    E --> F[Preview as competitor role]
    F --> G[Publish]
    G --> H{Event ACTIVE and<br/>challenge available?}
    H -->|Yes| I[Challenge visible to competitors]
    H -->|No| J[Published but not available]
    J --> K[Publish availability at the scheduled time]
    K --> I
```

Every step writes an audit entry: who created, who changed what, when.

## 7. Administrator: correct a score

```mermaid
flowchart TD
    A[Scorekeeper notices an incorrect award] --> B[Open score ledger for the competitor]
    B --> C[Select the entry and the correction type]
    C --> D[Enter correction value and reason]
    D --> E{Requires approval?}
    E -->|Yes: over 10% of leader's score, or after publication| F[Second authorised administrator approves]
    E -->|No| G[Post ledger correction]
    F --> G
    G --> H[New ledger entry appended:<br/>actor, reason, previous, new, timestamp]
    H --> I[Leaderboard recalculated from ledger]
    I --> J[Audit log updated]
```

Historical entries are never edited or deleted. See [SCORING_AND_FIRST_BLOOD.md](../modules/SCORING_AND_FIRST_BLOOD.md).

## 8. Event day: from closing to results

```mermaid
flowchart LR
    A[Competition CLOSED<br/>submissions stop] --> B[Verify ledger consistency]
    B --> C[Review unresolved reports and disputed solves]
    C --> D{Corrections needed?}
    D -->|Yes| E[Post audited corrections]
    D -->|No| F[Freeze final standings]
    E --> F
    F --> G[Publish RESULTS_PUBLISHED snapshot]
    G --> H[Awards and announcements]
    H --> I[Archive the event]
```

## 9. Error and edge behaviours visible to users

| Situation | What the user sees |
|---|---|
| Registration submitted with a full university | Clear message that competitor seats for that university are full, with a guest option when available |
| No competitor and no guest capacity | Clear message plus the KIUT Digital Club contact route |
| Flag submitted before the event starts | "The competition has not started" — not a flag error |
| Flag submitted after the deadline | "Submissions are closed" |
| Guest opens a challenge | Catalogue entry with public metadata; no description, no files, no submit control |
| Second check-in of the same ticket | Refusal with the original check-in time |
| Session expired mid-attempt | Re-authenticate, then retry; the submission is not silently lost |
| Rate limit reached | Explicit retry-after message, not a generic failure |

## Related documents

- [Competition lifecycle](COMPETITION_LIFECYCLE.md)
- [Roles and permissions](USER_ROLES_AND_PERMISSIONS.md)
- [Registration and verification](../modules/REGISTRATION_AND_VERIFICATION.md)
- [Administration](../modules/ADMINISTRATION.md)
