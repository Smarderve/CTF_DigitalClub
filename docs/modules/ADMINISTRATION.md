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

The permission set and the eight accepted role bundles are in [USER_ROLES_AND_PERMISSIONS.md](../product/USER_ROLES_AND_PERMISSIONS.md) §5 (D-10 accepted). Permission codes are the enforcement unit; an administrator may hold more than one bundle. MFA is mandatory for every administrator.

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
    D --> E{Sensitive adjustment?<br/>over 10% of current leader's score,<br/>or after results published?}
    E -->|Yes| F[Second authorised administrator approves<br/>requester cannot approve own request]
    E -->|No| G[Post the correction]
    F --> G
    G --> H[New ledger entry appended, linked to the previous]
    H --> I[Projection recalculated]
    I --> J[Audit entry written]
    J --> K[The competitor sees the corrected history]
```

Rules:

1. The original entry is never edited.
2. A correction without a reason is refused; every score adjustment is audited.
3. An administrator cannot correct their own score.
4. A second authorised approval is required for adjustments exceeding 10% of the current leader's score and for any adjustment made after results have been published (D-10); the requester cannot approve their own request.
5. Corrections after results publication require reopening the event, which is audited.
6. The competition integrity requirement is that any participant can be shown the complete chain of entries affecting their score.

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
- Verification (`registration.review`) and approval (`registration.decide`) are separate responsibilities (D-10); the decision screen shows missing verifications.
- The review window is 72 hours (D-07); stale reservations expire automatically; an extension is bounded to 48 hours, requires a reason and is audited.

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

Administrators with `audit.read` (Super Administrator and Auditor only, D-10) browse the log with filters by actor, action, target, date and event. The log is exportable for a post-event review; exports are audited. Document access and deletion are audited (D-15).

## 10. Permission administration

```mermaid
flowchart LR
    A[Super Administrator: admin.manage] --> B[Select staff account and one or more role bundles or individual codes]
    B --> C[Confirm the administrator has enrolled MFA]
    C --> D[Record grant with actor and reason]
    D --> E[Permissions apply on the next request]
    E --> F[Revocation takes effect immediately]
```

Rules:

- Only Super Administrators (holders of `admin.manage`) may grant or revoke administrative roles or permissions (D-10).
- No self-escalation; an administrator cannot grant themselves a role or permission.
- An administrator may hold multiple role bundles.
- `challenge.flag` is not included in any bundle; it is granted individually where flag custody is assigned.
- `audit.read` is restricted to Super Administrator and Auditor.
- MFA is mandatory for every administrator account.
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
| Ticket revoked by mistake | Normal reissue (revoke-first, new ticket with `replacement_of_id`, D-11) if the ticket was not checked in; a checked-in ticket correction needs Super Administrator authorization, a reason, a second approver and full audit |

## 13. Non-goals

- The administrative system is not a database browser. No raw record editing.
- It does not expose flags, documents or session data in list views.
- It does not bypass the state machine. An administrator cannot submit a flag for a competitor.

## Accepted decisions

| ID | Topic | Status |
|---|---|---|
| D-10 | 20 permission codes, eight role bundles, grant/revoke restricted to Super Administrators, `audit.read` restricted to Super Administrator and Auditor, two-person approval for sensitive score adjustments, mandatory admin MFA | Accepted |
| D-11 | Revoke-first ticket reissue; checked-in ticket correction workflow | Accepted |
| D-15 | Retention schedule and audited document access/deletion | Accepted |

No open decision applies to this module.

## Related documents

- [Roles and permissions](../product/USER_ROLES_AND_PERMISSIONS.md)
- [Access control](../security/ACCESS_CONTROL.md)
- [Scoring and first blood](SCORING_AND_FIRST_BLOOD.md)
- [Competition lifecycle](../product/COMPETITION_LIFECYCLE.md)
- [Backend architecture](../architecture/BACKEND_ARCHITECTURE.md)
