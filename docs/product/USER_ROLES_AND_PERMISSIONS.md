# User Roles and Permissions — KIUT Cyber CTF

This document is the canonical permission reference. Other documents link here instead of restating the matrix.

Permissions are enforced **on the backend**. The frontend hides or disables interface elements for usability only. Hiding a button is not a permission.

---

## 1. User categories

| Category | Description | Account state required |
|---|---|---|
| **Competitor** | An approved participant of the event. Plays individually. | Account `ACTIVE`, registration `APPROVED`, event role `COMPETITOR` |
| **Guest** (spectator) | An approved attendee who does not compete. | Account `ACTIVE`, registration `APPROVED`, event role `GUEST` |
| **Administrator** | An operator of the event with one or more delegated responsibilities. | Account `ACTIVE`, staff membership, MFA satisfied, permission for the specific action |

Anonymous visitors are a fourth, implicit audience: they may see only the public event landing information that the event configuration exposes.

There is **no team role**. Individual competition only.

## 2. Event role versus account

A user account can hold different event roles across events. Roles are attached to the **registration for an event**, not only to the account. Authorisation checks therefore test the role for the event being accessed, not a single global flag.

```
Account (identity, credentials)
  └── Registration(event, role=COMPETITOR|GUEST, status=APPROVED)
        └── Participant capability for that event
```

Administrator rights are separate: staff membership plus zero or more assigned administrative permissions, scoped to an event where applicable.

## 3. Competitor permissions

### May

| Area | Permission |
|---|---|
| Own profile | View and edit own display name, contact details and password |
| Own registration | View registration status, submitted information and decision |
| Event | View event information, schedule, rules and announcements |
| Challenge catalogue | List categories and challenges that are **published and available** |
| Challenge content | Read description, download attachments, view own unlocked hints |
| Hints | Access hints within the event's per-challenge access limits (free; no point deduction) (D-06) |
| Submissions | Submit flags for own account only |
| Own history | View own submissions, own solves, own score breakdown |
| Leaderboard | View the leaderboard and public solve activity |
| Ticket | View and display own QR ticket |
| Account | Change password, request recovery, log out |

### May not

| Prohibited | Reason |
|---|---|
| See another competitor's submissions, email, university registration number or uploaded documents | Private personal data |
| Submit on behalf of another user, or set `user_id` in a request | Identity comes from the session |
| Set or influence `points`, `score`, `rank`, `solved`, `first_blood` | Scoring is server-authoritative |
| Read flags or expected answers in any response | Flag confidentiality |
| Access challenges that are unpublished, unavailable, or belong to another event | Availability control |
| Access administrative endpoints | Function-level authorisation |
| Access a challenge before the event reaches `ACTIVE` | Competition state guard |
| Submit after the event leaves `ACTIVE` (or after the individual deadline) | Deadline enforcement |
| Change event state, quotas or registrations | Administrative functions |

## 4. Guest (spectator) permissions

The guest experience is designed as a complete spectator product. It is not a stripped competitor view. But the data boundary is strict.

### May

| Area | Permission |
|---|---|
| Event | View public event information, schedule, rules and announcements |
| Challenge catalogue | View challenge **name, category, difficulty**, and point value where the event marks it public |
| Challenge statistics | View solve counts and solve activity per challenge |
| Solve activity | View public solve activity (display name and university only); subject to scoreboard freeze (D-13, D-14) |
| First blood | View first-blood holders |
| Leaderboard | View rankings, scores and solved counts |
| Own profile | View own registration status, edit own display name and password |
| Ticket | View and display own QR ticket |

### Must not — enforced on the backend

| Prohibited | Enforcement |
|---|---|
| Read challenge **descriptions** | Guest-safe serialiser; description field absent, not blank |
| Read **hints** (locked or unlocked) | Hints endpoint requires competitor role |
| List or download **attachments** | Attachment endpoint requires competitor role; no public media path for challenge files |
| Obtain **flags** or expected answers | Flags never serialised to any client |
| Use **submission** endpoints | Submission endpoints require competitor role; guests receive `403` |
| Read other competitors' private data (email, university details, documents) | Object-level authorisation and field filtering |
| Call competitor-only endpoints | Function-level authorisation per API area |
| Access administrative data | Role check plus permission check |

A guest who calls a protected endpoint directly with a valid session must receive `403 Forbidden` (or `404` where revealing existence is itself sensitive). The response must not contain the protected content, nor a description detailed enough to reconstruct it.

## 5. Administrator permissions

Administrative capability is **decomposed**. The platform must not treat "administrator" as unlimited access.

### 5.1 Administrative permission set (accepted, D-10)

These 20 permission codes are the enforcement unit. Authorisation checks a specific code, never "is an administrator".

| Permission | Grants |
|---|---|
| `event.configure` | Create and edit events, schedule, rules, scoring mode, visibility, freeze setting |
| `event.transition` | Move an event between states (open, start, freeze, close, publish) |
| `university.manage` | Create and edit universities |
| `allocation.manage` | Set competitor and guest quotas per university |
| `registration.review` | Read submitted registrations and identity documents; record verification |
| `registration.decide` | Approve or reject registrations |
| `participant.manage` | Suspend, deactivate, force-activate or reinstate participant accounts |
| `challenge.manage` | Create, edit, publish, unpublish, retire challenges and categories |
| `challenge.file` | Upload, replace and remove challenge attachments |
| `challenge.flag` | Set or rotate challenge flags |
| `hint.manage` | Create, configure access limits and release hints (free hints) |
| `scoring.configure` | Set scoring mode, dynamic parameters, per-challenge values |
| `scoring.adjust` | Post a ledger correction with a reason |
| `submission.monitor` | Read submission logs and abuse signals |
| `leaderboard.manage` | Recalculate standings, hide or restore a competitor, publish final results |
| `announcement.publish` | Create and publish announcements |
| `ticket.manage` | Revoke and reissue tickets |
| `checkin.perform` | Validate tickets at the venue and record attendance |
| `audit.read` | Read the audit log (restricted to Super Administrator and Auditor) |
| `admin.manage` | Grant or revoke administrative roles or permissions (Super Administrator only) |

### 5.2 Role bundles (accepted, D-10)

Permission codes are the enforcement unit; roles are named bundles. An administrator may hold more than one bundle. Only holders of `admin.manage` (Super Administrators) may grant or revoke roles or permissions.

| Role bundle | Permission codes |
|---|---|
| Super Administrator | `admin.manage`, `audit.read`, `event.configure`, `event.transition`, `university.manage`, `allocation.manage`, `participant.manage`, `announcement.publish`, `leaderboard.manage`, `ticket.manage` |
| Competition Manager | `event.configure`, `event.transition`, `university.manage`, `allocation.manage`, `announcement.publish`, `submission.monitor`, `leaderboard.manage` |
| Registration Verifier | `registration.review` |
| Registration Approver | `registration.review`, `registration.decide` |
| Challenge Manager | `challenge.manage`, `challenge.file`, `hint.manage` |
| Scoring Administrator | `scoring.configure`, `scoring.adjust`, `submission.monitor`, `leaderboard.manage` |
| Venue Check-in Operator | `checkin.perform` |
| Auditor | `audit.read` |

`challenge.flag` is not included in any bundle; a Super Administrator grants it individually where flag custody is assigned. Sensitive permissions are never granted merely because a user is an administrator.

### 5.3 Administrator rules

1. **Separation of duties.** Verification (`registration.review`) and approval (`registration.decide`) are separate roles; a scorer cannot delete ledger entries; large or post-publication adjustments need a second approver.
2. **No self-service privilege escalation.** No user can grant themselves a permission; only Super Administrators grant or revoke roles or permissions.
3. **No self-approval.** An administrator cannot approve or decide their own registration, adjust their own score, or approve their own adjustment request.
4. **Scoped by event.** Permissions apply to specific events where the model supports it.
5. **Audited.** Every privileged action writes an audit entry with actor, action, target, before and after values, timestamp and request context. Score adjustments require a reason and an audit record.
6. **Audit log restricted.** `audit.read` is held only by Super Administrator and Auditor.
7. **Sensitive score adjustments.** A second authorised approval is required for adjustments exceeding 10% of the current leader's score, and for any adjustment made after results are published. The requester cannot approve their own request.
8. **Flag access is separate.** Being an administrator or Challenge Manager does not grant `challenge.flag`.
9. **MFA mandatory.** Every administrator account requires MFA before privileged actions (D-02, D-10).
10. **Revocable.** Removing a permission takes effect on the next request, not at the next login.

## 6. Permission matrix

Legend: ✓ allowed · ✗ denied · — not applicable · (L) limited by configuration or ownership

| Capability | Anonymous | Guest | Competitor | Administrator |
|---|---|---|---|---|
| View public event landing page | ✓ (L) | ✓ | ✓ | ✓ |
| View announcements | ✓ (L) | ✓ | ✓ | ✓ |
| Register for the event | ✓ | — | — | — |
| Log in | ✓ | ✓ | ✓ | ✓ |
| View own registration status | ✗ | ✓ | ✓ | ✓ |
| View challenge name, category, difficulty | ✗ | ✓ | ✓ | ✓ |
| View challenge point value | ✗ | ✓ (L) | ✓ | ✓ |
| View challenge description | ✗ | ✗ | ✓ | ✓ |
| Download challenge attachments | ✗ | ✗ | ✓ | ✓ |
| View hints | ✗ | ✗ | ✓ (L) | ✓ |
| Submit a flag | ✗ | ✗ | ✓ | ✗ (unless also competitor) |
| View own submissions | ✗ | ✗ | ✓ | ✓ (own) |
| View another user's submissions | ✗ | ✗ | ✗ | ✓ (L, `submission.monitor`) |
| View own score and solve history | ✗ | ✗ | ✓ | ✓ (own) |
| View leaderboard | ✓ (L) | ✓ | ✓ | ✓ |
| View solve activity and first blood | ✓ (L) | ✓ | ✓ | ✓ |
| View own QR ticket | ✗ | ✓ | ✓ | ✓ (own) |
| Validate a ticket at the venue | ✗ | ✗ | ✗ | ✓ (L, `checkin.perform`) |
| Approve or reject a registration | ✗ | ✗ | ✗ | ✓ (L) |
| Read identity documents | ✗ | ✗ | ✗ | ✓ (L, `registration.review`) |
| Create or edit challenges | ✗ | ✗ | ✗ | ✓ (L) |
| Set or rotate flags | ✗ | ✗ | ✗ | ✓ (L, `challenge.flag`) |
| Adjust a score | ✗ | ✗ | ✗ | ✓ (L, `scoring.adjust`) |
| Change event state | ✗ | ✗ | ✗ | ✓ (L, `event.transition`) |
| Read the audit log | ✗ | ✗ | ✗ | ✓ (L, `audit.read`) |
| Assign administrative permissions | ✗ | ✗ | ✗ | ✓ (L, `admin.manage`) |

## 7. Enforcement points

| Layer | Responsibility |
|---|---|
| Authentication | Establish identity. Never authorise by itself. |
| Function-level authorisation | Per endpoint: which roles may call it at all |
| Object-level authorisation | Per record: may *this* user act on *this* object |
| Field-level filtering | Choose the serialiser by role; do not post-filter |
| State guards | Competition state, challenge availability, registration status |
| Frontend | Display convenience only. Never the security boundary. |

See [ACCESS_CONTROL.md](../security/ACCESS_CONTROL.md) for the implementation rules.

## 8. Special cases

| Case | Rule |
|---|---|
| A user is both an administrator and a competitor | Both roles apply. Administrative actions still require the administrative permission; competing uses the competitor role. Admin actions on their own score are forbidden. |
| A registration is rejected after approval | Participant capabilities are revoked immediately by registration status, not by deleting the account. |
| A competitor is disqualified | `leaderboard.manage` hides them from standings; their ledger history is retained. |
| An account is suspended mid-event | Sessions are invalidated; existing solve records remain, subject to the decision of the organisers. |
| A guest requests an attachment by guessed URL | Denied. Attachment identifiers are not public and the endpoint checks role. |
| An administrator without `challenge.flag` opens a challenge | The flag value is not returned by the read endpoint for that role. |

## Accepted decisions affecting this document

- **D-02** — server-side sessions with CSRF; MFA mandatory for every administrator.
- **D-10** — 20 permission codes, eight role bundles, grant/revoke restricted to Super Administrators, `audit.read` restricted, two-person approval for sensitive score adjustments.
- **D-13** — public leaderboard display: display name and university, with genuine public-listing opt-out.
- **D-14** — optional scoreboard freeze hides the live leaderboard and live solve feed from competitors and guests.

No open decision applies to this document. See [DECISION_REGISTER.md](../planning/DECISION_REGISTER.md).
