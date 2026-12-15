# Administration — KIUT Cyber CTF

Owns: the administrative product surface, its modules, its workflows, its role separation and its audit obligations.

The administrative system is a major part of the product, not a convenience panel.

---

## 1. Principles

| # | Principle |
|---|---|
| A1 | No administrator has unrestricted access by default. Permissions are granted individually. |
| A2 | Every privileged action is authorised on the server and audited. |
| A3 | Workflows that change competition data preserve history. Nothing is silently overwritten. |
| A4 | Administrative screens show the current state clearly, including what will happen to real participants. |
| A5 | Dangerous actions are confirmed with the affected objects named, not with a generic "are you sure". |

## 2. Modules

| # | Module | Permission | Main data |
|---|---|---|---|
| 1 | Overview and competition status | any administrator | Event state, queue depth, submission rate, alerts |
| 2 | Competition configuration | `event.configure` | Name, schedule, rules, visibility, scoring mode |
| 3 | University management | `university.manage` | Universities, type, active state |
| 4 | University allocations | `allocation.manage` | Limits, occupancy, availability |
| 5 | Competitor registration management | `registration.review` | Queue, applications, decisions |
| 6 | Guest registration management | `registration.review` | Guest queue and decisions |
| 7 | Identity verification | `registration.review` | Documents, verification records |
| 8 | Account management | `participant.manage` | Account state, suspension, reinstatement |
| 9 | Challenge categories | `challenge.manage` | Categories and ordering |
| 10 | Challenge management | `challenge.manage` | Challenge content and publication |
| 11 | Challenge file management | `challenge.file` | Attachments, uploads, replacement |
| 12 | Flag configuration | `challenge.flag` | Flags and matching rules |
| 13 | Scoring configuration | `scoring.configure` | Mode, values, dynamic parameters |
| 14 | Submission monitoring | `submission.monitor` | Attempts, outcomes, abuse signals |
| 15 | First-blood monitoring | `scoring.adjust` | First-blood records and timing |
| 16 | Leaderboard management | `leaderboard.manage` | Projection rebuild, hiding, publication |
| 17 | Announcements | `announcement.publish` | Event announcements |
| 18 | Ticket management | `ticket.manage` | Issuance, revocation, replacement |
| 19 | Venue check-in | `checkin.perform` | Validation and attendance |
| 20 | Final results | `leaderboard.manage` | Consistency checks, snapshot publication |
| 21 | Audit logs | `audit.read` | Activity history |
| 22 | Administrative permissions | `admin.manage` | Granting and revoking permissions |

The permission set and proposed roles are in [USER_ROLES_AND_PERMISSIONS.md](../product/USER_ROLES_AND_PERMISSIONS.md) §5. Final role boundaries are **D-10**.

## 3. Overview module

The landing screen answers, at a glance:

| Question | Shown |
|---|---|
| What state is the event in? | Current state, next scheduled transition |
| Are registrations under control? | Pending reviews, approved, rejected, reservations released today |
| Is capacity healthy? | Universities at or over capacity |
| Is the competition running? | Submissions per minute, correct versus incorrect, rate-limit hits |
| Is anything wrong? | Failed health checks, ledger inconsistencies, unusual activity |
| What happened recently? | Latest audit entries, latest first bloods |

The overview never becomes a control panel for destructive actions; it links to the module that owns each action.

## 4. Core workflow: create, configure, publish a challenge

```mermaid
flowchart TD
    A[challenge.manage: create draft] --> B[Set name, slug, category, difficulty,<br/>delivery type, scoring mode, base points]
    B --> C[Write the description]
    C --> D[challenge.file: upload attachments]
    D --> E[challenge.flag: set flag and matching rule]
    E --> F[hint.manage: add hints if used]
    F --> G[Preview exactly as a competitor sees it]
    G --> H{Publish guard passes?}
    H -->|No| I[Show the blocking items:<br/>missing flag, missing category, invalid points]
    I --> B
    H -->|Yes| J[Publish]
    J --> K[Set availability window]
    K --> L{Event ACTIVE?}
    L -->|Yes| M[Competitors can open it]
    L -->|No| N[Available at the configured time]
```

Blocking items are listed explicitly. The publish guard is not a silent failure.

## 5. Core workflow: correct a scoring issue

```mermaid
flowchart TD
    A[submission.monitor: spot the anomaly] --> B[Open the competitor's ledger]
    B --> C[Choose the ledger entry and the correction type]
    C --> D[Enter the amount and a mandatory reason]
    D --> E{Above approval threshold?}
    E -->|Yes| F[Second administrator approves]
    E -->|No| G[Post the correction]
    F --> G
    G --> H[New ledger entry appended, linked to the previous]
    H --> I[Projection recalculated]
    I --> J[Audit entry written]
    J --> K[The competitor sees the corrected history]
```

Rules:

1. The original entry is never edited.
2. A correction without a reason is refused.
3. An administrator cannot correct their own score.
4. Corrections after results publication require reopening the event, which is audited.
5. The competition integrity requirement is that any participant can be shown the complete chain of entries affecting their score.

## 6. Core workflow: review and approve registrations

```mermaid
flowchart TD
    A[Registration queue] --> B[Filter by university, audience, status]
    B --> C[Open an application]
    C --> D[Read submitted data and documents]
    D --> E[Record verification outcome]
    E --> F{Verifications complete?}
    F -->|No| G[Request more information or reject]
    F -->|Yes| H{Decision}
    H -->|Approve| I[Approve with optional note]
    H -->|Reject| J[Reject with mandatory reason]
    I --> K[Ticket issued, notified; account ACTIVE after email verification or admin force-activate]
    J --> L[Seat released, ticket revoked, notified with reason]
```

Requirements:

- Documents open in a viewer with no download needed where possible; downloads are audited.
- The queue shows wait time so old applications are not forgotten.
- Batch approval is allowed with a summary confirmation listing every affected application.
- An administrator cannot decide their own registration.

## 7. Core workflow: registration and capacity management

Covered in detail in [UNIVERSITY_ALLOCATIONS.md](UNIVERSITY_ALLOCATIONS.md). Administrative requirements:

- Occupancy is shown as limit, reserved, available, per audience.
- A change that cannot be applied is refused with the reason.
- Every change is audited with previous and new values.

## 8. Core workflow: event day operations

| Time | Action | Module |
|---|---|---|
| Before opening | Verify registrations, challenges, flags, tickets | Overview, challenges, flags |
| Opening | Transition to `ACTIVE` | Configuration |
| During | Monitor submissions, solve feed and anomalies | Submission monitoring, first blood |
| Mid-event | Optionally freeze the scoreboard | Configuration |
| Problems | Unpublish a broken challenge, adjust scores with audit | Challenge management, scoring |
| Closing | Transition to `CLOSED` | Configuration |
| After closing | Consistency checks, corrections, publish results | Final results |
| Venue | Validate tickets and record attendance | Venue check-in |

## 9. Audit logging

Every module writes audit entries through one shared service. The log is append-only.

| Recorded | Not recorded |
|---|---|
| Actor, action code, target type and id, event | Passwords or password hashes |
| Before and after values for changed fields, filtered | Session identifiers or tokens |
| Reason where required | Flag values |
| Request id, truncated IP, timestamp | Uploaded document contents |
| Outcome (success or refusal) | Full personal data beyond what the action needs |

Administrators with `audit.read` browse the log with filters by actor, action, target, date and event. The log is exportable for a post-event review.

## 10. Permission administration

```mermaid
flowchart LR
    A[admin.manage: invite or select a staff account] --> B[Assign permission set]
    B --> C[Require MFA enrolment]
    C --> D[Record grant with actor and reason]
    D --> E[Permissions apply on the next request]
    E --> F[Revocation takes effect immediately]
```

Rules:

- No self-escalation.
- The person who grants a permission cannot be the only approver for their own grant where a second approver is configured.
- Revocation invalidates the affected sessions where the permission was security-critical.
- Permission changes are audited.

## 11. Administrative safety rails

| Rail | Purpose |
|---|---|
| Confirmation with named targets | Prevent "select all and delete" mistakes |
| Mandatory reason on destructive or fairness-affecting actions | Makes the audit meaningful |
| Two-person approval above a threshold | Limits a single mistaken correction |
| Self-action prohibition (own registration, own score) | Prevents conflict of interest |
| Dry-run preview for bulk operations | Shows what would change before it changes |
| No hard delete of competition records | Preserves history |
| Rate limits on administrative endpoints | Limits damage from a compromised admin session |

## 12. Administrative error handling

| Mistake | Recovery |
|---|---|
| Wrong registration approved | Reverse the decision with an audited override; the seat is released again |
| Wrong registration rejected | Reopen the decision if capacity still exists; if the seat is gone, record the outcome and inform the applicant |
| Challenge published with a wrong flag | Rotate the flag (audited) and announce the correction; earlier valid solves stand |
| Wrong points on a challenge | Correct future solves through configuration, and correct earlier awards through the ledger |
| Results published with an error | Reopen, correct, republish; both snapshots kept |
| Ticket revoked by mistake | Reissue a new ticket (D-11) |

## 13. Non-goals

- The administrative system is not a database browser. No raw record editing.
- It does not expose flags, documents or session data in list views.
- It does not bypass the state machine. An administrator cannot submit a flag for a competitor.

## Open decisions

| ID | Topic |
|---|---|
| D-10 | Exact administrator roles and permission boundaries |
| D-11 | Ticket revocation and replacement policy |

## Related documents

- [Roles and permissions](../product/USER_ROLES_AND_PERMISSIONS.md)
- [Access control](../security/ACCESS_CONTROL.md)
- [Scoring and first blood](SCORING_AND_FIRST_BLOOD.md)
- [Competition lifecycle](../product/COMPETITION_LIFECYCLE.md)
- [Backend architecture](../architecture/BACKEND_ARCHITECTURE.md)
