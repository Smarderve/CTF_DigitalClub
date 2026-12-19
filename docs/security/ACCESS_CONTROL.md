# Access Control — KIUT Cyber CTF

How authorisation is designed and enforced. The permission matrix is in [USER_ROLES_AND_PERMISSIONS.md](../product/USER_ROLES_AND_PERMISSIONS.md); this document covers the mechanism.

---

## 1. Two questions, always

Every protected operation answers both:

1. **Function level** — may this role call this operation at all?
2. **Object level** — may this actor act on this specific record?

Neither replaces the other. An endpoint that checks only the role lets a competitor read another competitor's registration; an endpoint that checks only ownership lets a guest reach a competitor-only resource.

## 2. Layers

```mermaid
flowchart TD
    A[Request] --> B{Authenticated?}
    B -->|No| Z1[401]
    B -->|Yes| C{Function permission?}
    C -->|No| Z2[403 or 404]
    C -->|Yes| D{Object authorisation?}
    D -->|No| Z3[403 or 404]
    D -->|Yes| E{State guard?}
    E -->|No| Z4[409 or 404]
    E -->|Yes| F{Field filtering by role}
    F --> G[Operation]
```

| Layer | Implemented by | Example |
|---|---|---|
| Authentication | DRF authentication classes, Django sessions | Session cookie or token |
| Function permission | DRF permission classes per view | Guests cannot reach `POST /submissions/` at all |
| Object authorisation | Service function, before any read or write | A competitor cannot open another competitor's registration |
| State guard | Service, consulting the event state | No submission when the event is `CLOSED` |
| Field filtering | Serialiser selected by role | Guest challenge payload has no description |
| Audit | Service, after the decision | Privileged actions recorded |

## 3. Function-level authorisation

Rules:

1. Every view declares an explicit permission class. The project default must be deny, not `AllowAny`.
2. Administrative permission codes are checked explicitly (`challenge.flag`, `scoring.adjust`, and so on), not a single `is_staff` flag.
3. Read and write permissions can differ: an auditor can read the ledger but not post a correction.
4. A permission class is not a place for business rules. It answers "may this role call this?", not "is the competition open?".

Permission naming follows `area.action`: `registration.review`, `registration.decide`, `challenge.manage`, `challenge.file`, `challenge.flag`, `scoring.configure`, `scoring.adjust`, `leaderboard.manage`, `event.configure`, `event.transition`, `allocation.manage`, `university.manage`, `participant.manage`, `announcement.publish`, `ticket.manage`, `checkin.perform`, `audit.read`, `admin.manage`.

## 4. Object-level authorisation

| Object | Who may access it |
|---|---|
| Own registration | The owner, always; staff with `registration.review` |
| Another user's registration | Only `registration.review` |
| Own submissions and solves | The owner; `submission.monitor` for others |
| Challenge content | Competitors with an approved registration for that event, when available; staff with `challenge.manage` |
| Challenge attachments | The same as content, and never guests |
| Identity document | `registration.review` only |
| Own ticket | The owner |
| Ticket validation | `checkin.perform` only |
| Own score history | The owner; `scoring.adjust` and `audit.read` for others |
| Audit entry | `audit.read` |

Implementation rules:

- Resolve the subject from the session. A subject id in the request body or query is rejected.
- Check ownership **inside** the service, not only in the view, so that management commands and tests cannot bypass it.
- Prefer `404` over `403` where revealing the object's existence is itself sensitive (another user's registration, an unavailable challenge).

## 5. Field-level filtering

| Approach | Verdict |
|---|---|
| Serialise everything, then delete fields | **Forbidden.** A later field addition leaks by default. |
| Choose the serialiser by role before serialisation | **Required.** The guest serialiser has no description field at all. |
| Query only the fields needed | Recommended for hot paths and for privacy-sensitive reads |

The test for this is a contract test: assert that the guest payload has no key named `description`, `hint`, `attachment`, `flag`, or `expected_answer`, and that the competitor payload does.

## 6. State guards

| Guard | Refusal |
|---|---|
| Event not `ACTIVE` or `FROZEN` | `409 COMPETITION_CLOSED` |
| Challenge unavailable | `404 NOT_AVAILABLE` (competitor) |
| Registration not `APPROVED` | `403 NOT_ELIGIBLE` |
| Account not `ACTIVE` | `403` |
| Ticket already checked in | `200 ALREADY_CHECKED_IN` or `409`, per the ticket contract |
| Registration already decided | `409` |

State guards live in the service layer so that every caller gets them.

## 7. Administrative privilege boundaries

| Boundary | Rule |
|---|---|
| Separation of duties | Reading identity documents, deciding registrations and adjusting scores are distinct permissions |
| Flag access | `challenge.flag` is separate from `challenge.manage` |
| Self-action | An administrator cannot decide their own registration or adjust their own score |
| Two-person rule | A second authorised approval is required for score adjustments exceeding 10% of the current leader's score and for any adjustment after results publication; the requester cannot approve their own request (D-10 accepted) |
| Scoped grants | A permission may be granted for one event only |
| Immediate effect | Revocation applies on the next request, not at next login |
| No escalation | A user cannot grant themselves a permission; `admin.manage` cannot be self-granted |
| Framework admin | Restricted to trusted staff, MFA required, not the primary administrative surface |

Role bundles (D-10 accepted): Super Administrator, Competition Manager, Registration Verifier, Registration Approver, Challenge Manager, Scoring Administrator, Venue Check-in Operator, Auditor. Permission codes are the enforcement unit; only Super Administrators grant or revoke roles; `audit.read` is restricted to Super Administrator and Auditor; MFA is mandatory for every administrator. Full mapping: [USER_ROLES_AND_PERMISSIONS.md](../product/USER_ROLES_AND_PERMISSIONS.md) §5.2.

## 8. Guest isolation — the explicit contract

This is the most likely place for a regression, so it is written as a testable contract.

**Guest requests must succeed for:**

- Event public information, schedule, rules, announcements.
- Challenge list and detail with `name`, `category`, `difficulty`, `points` (where public), `solve_count`, `first_blood`.
- Leaderboard, solve activity.
- Own profile, own registration status, own ticket.

**Guest requests must be refused for:**

- `GET /challenges/{slug}` returning any of: `description`, `hints`, `attachments`, `flag`, `expected_answer`, `solution`, `writeup`.
- `GET /challenges/{slug}/attachments/{id}` — refuse.
- `GET /challenges/{slug}/hints` — refuse.
- `POST /challenges/{slug}/hints/{id}/access` (or unlock) — refuse; guests never access hints (D-06).
- `POST /submissions/` — refuse.
- Any `/admin/*` route — refuse.
- Any other user's registration, submissions, score history or ticket — refuse.

Refusals must not include the protected content in the body, in a header, or in an error detail. `403` is the expected status for a role refusal; `404` is acceptable where existence is sensitive.

## 9. Testing access control

| Test | Expected |
|---|---|
| Guest calls submission endpoint | `403`, no points recorded, attempt logged |
| Guest calls attachment endpoint | `403`, no bytes returned |
| Guest detail payload | No forbidden keys |
| Competitor A requests competitor B's registration | `404` or `403`, no data |
| Competitor submits with `user_id` of another user | `400`, no solve created |
| Administrator without `challenge.flag` reads a challenge | Flag field absent |
| Administrator without `scoring.adjust` posts a correction | `403` |
| Deactivated user reuses a session | `401` |
| Rejected registration calls competitor endpoints | `403` |
| Anonymous calls any `/admin/*` route | `401` |

These are required before the release. See [SECURITY_TESTING.md](SECURITY_TESTING.md).

## 10. Common mistakes to avoid

| Mistake | Consequence |
|---|---|
| Relying on the UI to hide a control | Direct API call succeeds |
| Checking the role in the view but not in the service | A management command or task bypasses the check |
| Filtering fields after serialisation | Future fields leak |
| Using a sequential id as the only access token | Enumeration of other users' data |
| Treating `is_staff` as "can do everything" | No least privilege; one mistake is total |
| `AllowAny` as the project default | Every new endpoint is open until someone remembers |
| Catching a permission exception and continuing | Fail-open behaviour |
| Returning a detailed 403 that names the missing permission and the object | Information disclosure |

## Related documents

- [Roles and permissions](../product/USER_ROLES_AND_PERMISSIONS.md)
- [Security architecture](SECURITY_ARCHITECTURE.md)
- [Threat model](THREAT_MODEL.md) — T16 to T21
- [API architecture](../architecture/API_ARCHITECTURE.md)
- [Backend architecture](../architecture/BACKEND_ARCHITECTURE.md) §8
