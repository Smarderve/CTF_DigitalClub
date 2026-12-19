# Authorization Design — KIUT Cyber CTF

How the backend decides what an authenticated actor may do. The permission matrix is canonical in [USER_ROLES_AND_PERMISSIONS.md](../product/USER_ROLES_AND_PERMISSIONS.md); the enforcement rules are in [ACCESS_CONTROL.md](ACCESS_CONTROL.md). This document gives the technical design for the Django/DRF implementation.

**Status:** approved design. Permission codes and the eight role bundles are accepted as **D-10** (2026-12-15). Nothing is implemented.

---

## 1. The actor

```text
Actor {
  user_id          # from the session / token, never from the request body
  account_state    # ACTIVE required for anything protected
  mfa_satisfied    # required for administrator endpoints
  event_id         # event in scope of the request
  event_role       # COMPETITOR | GUEST | null  (from registrations.role_for_event)
  permissions      # set of active administrative permission codes for the event (global + event-scoped)
}
```

Rules:

- The actor is resolved once per request by an authentication helper and passed explicitly into services.
- `permissions` are read from `administrator_permissions` on each request (a cached copy is allowed only inside one request, never across requests).
- A permission grant scoped to event E applies only when the request's event is E. A global grant (`event_id IS NULL`) applies to every event.
- `event_role` is for the event in scope, not a global flag. The same account can be a competitor in one event and a guest in another.

---

## 2. Decision flow

```mermaid
flowchart TD
    A[Request] --> B{Authenticated?}
    B -->|No| Z1[401 NOT_AUTHENTICATED]
    B -->|Yes| C{Account ACTIVE?}
    C -->|No| Z2[403 ACCOUNT_INACTIVE]
    C -->|Yes| D{Function permission<br/>for this endpoint?}
    D -->|No| Z3[403 FORBIDDEN<br/>or 404 if existence hidden]
    D -->|Yes| E{Object authorisation?<br/>ownership / scope}
    E -->|No| Z4[403 / 404]
    E -->|Yes| F{State guard?<br/>event state, deadline, registration status, availability}
    F -->|No| Z5[409 / 404]
    F -->|Yes| G{Field filtering by role}
    G --> H[Service executes]
    H --> I[Audit if privileged or security-relevant]
```

Every layer is mandatory. The order matters: cheap identity checks first, then permission, then object ownership, then state, then serialisation.

---

## 3. Function-level authorisation (endpoint level)

| Mechanism | Design |
|---|---|
| Default | Project default permission class is deny; every view declares an explicit permission class or list |
| Public views | Declare `AllowAny` explicitly and are listed in [API_PERMISSIONS.md](../api/API_PERMISSIONS.md) |
| Participant views | `IsCompetitor`, `IsGuest`, `IsApprovedAttendee` classes that call `registrations.role_for_event` |
| Administrator views | `HasAdminPermission("code")` classes; `IsAnyAdministrator` for the overview only |
| Permission class rules | It answers "may this role call this endpoint?". It does not check event state or object ownership. It must fail closed on error |
| DRF view sets | No `ModelViewSet` default `queryset` that would expose another user's rows; custom querysets are filtered by actor in the selector |

Permission class sketch (pseudocode, not implementation):

```text
class HasAdminPermission(BasePermission):
    def has_permission(self, request, view):
        actor = request.actor
        required = view.required_permission     # always set explicitly
        return actor and actor.account_state == ACTIVE and actor.mfa_satisfied \
               and required in actor.permissions
```

A missing `required_permission` is a programming error; the class denies rather than defaulting to allow.

---

## 4. Object-level authorisation (service level)

Object checks live in the service so that a management command, a task or a future endpoint cannot bypass them.

| Object | Rule | Failure |
|---|---|---|
| Own registration | `registration.user_id == actor.user_id` | `404` for another user's id |
| Another user's registration | `registration.review` permission | `403`/`404` |
| Own submissions / solves / score | `user_id == actor.user_id` | `404` |
| Another user's submissions | `submission.monitor` | `404` |
| Challenge content | `event_role == COMPETITOR` and challenge open; or admin with `challenge.manage` | `403`/`404` |
| Attachment | Same as content; admin needs `challenge.file` | `403`/`404` |
| Identity document | `registration.review` | `404` |
| Ticket (own) | `ticket.registration.user_id == actor.user_id` | `404` |
| Ticket validation | `checkin.perform`; by reference only | `403` |
| Score adjustment target | `scoring.adjust`; target user id ≠ actor user id | `403 SELF_ACTION` |
| Permission grant | `admin.manage`; target user ≠ actor, no self-grant | `403 SELF_GRANT` |
| Registration decision | `registration.decide`; applicant ≠ actor | `403 SELF_ACTION` |

Rules:

- Resolve the subject from the session. A `user_id` in the body or query for these operations is rejected, not honoured.
- Return `404` where revealing existence is sensitive.
- An object check is never done only in the view or only in a serialiser.

---

## 5. State guards

| Guard | Function | Refusal |
|---|---|---|
| Event accepting submissions | `events.accepts_submissions(event)` (state in `ACTIVE`/`FROZEN` + server time ≤ `ends_at`) | `409 COMPETITION_CLOSED` |
| Event accepting registrations | `events.accepts_registrations(event)` (state `REGISTRATION_OPEN` + window) | `409 REGISTRATION_NOT_OPEN` |
| Challenge open | `challenges.challenge_is_open(challenge, event)` (published + available + window) | `404 NOT_AVAILABLE` |
| Competitor eligible | `registrations.is_approved_competitor(user, event)` | `403 NOT_ELIGIBLE` |
| Registration decidable | status in `SLOT_RESERVED`/`UNDER_REVIEW` (or override rule) | `409 ALREADY_DECIDED` |
| Ticket checkable | registration `APPROVED`, ticket active, check-in window | result `NOT_APPROVED`/`REVOKED`/`CHECKIN_CLOSED` |
| Results publishable | event `CLOSED`, consistency checks pass | `409` |

Guards live in services, not in serialisers.

---

## 6. Field-level filtering

- The serialiser is selected by role **before** the object is serialised.
- Guest challenge serialiser has no `description`, `hints`, `attachments`, `flag` or `expected_answer` fields at all.
- Competitor serialiser has no flag fields either.
- Admin serialisers expose only the fields the permission allows: a user without `challenge.flag` receives no flag metadata endpoint result; flag values are never returned to anyone.
- The API never serialises a full object and then removes keys.

Contract tests assert the presence or absence of keys for each role.

---

## 7. Administrative permission model

### 7.1 Structure

| Element | Design |
|---|---|
| Permission codes | Fixed list of 20 codes, defined in code (`accounts/permissions.py`), validated on grant and on migration |
| Grants | `AdministratorPermission` rows `(user, permission_code, event_id nullable, granted_by, granted_at, revoked_at)` |
| Roles | Named bundles of codes, **expanded into grants** when assigned. No separate role table is required for authorization. A `granted_role` note may be stored for UI and audit readability |
| Checks | Per request, per code. Never check a role name |
| Scope | Global (`event_id NULL`) or one event |
| Bootstrap | One initial system superuser created by a management command outside the normal API path; its actions are still audited |
| Revocation | Set `revoked_at`; effective on the next request |

### 7.2 Role bundles (accepted — D-10)

| Role bundle | Permission codes | Notes |
|---|---|---|
| Super Administrator | `admin.manage`, `audit.read`, `event.configure`, `event.transition`, `university.manage`, `allocation.manage`, `participant.manage`, `announcement.publish`, `leaderboard.manage`, `ticket.manage` | Only holder of `admin.manage`; does not inherit `challenge.flag` or `scoring.adjust`; self-action prohibitions apply |
| Competition Manager | `event.configure`, `event.transition`, `university.manage`, `allocation.manage`, `announcement.publish`, `submission.monitor`, `leaderboard.manage` | Runs the event; no score adjustment unless separately granted |
| Registration Verifier | `registration.review` | Read-only review; cannot decide |
| Registration Approver | `registration.review`, `registration.decide` | Approves/rejects; verification and approval are separate responsibilities |
| Challenge Manager | `challenge.manage`, `challenge.file`, `hint.manage` | Publishes content and manages free hints; `challenge.flag` is separate and not in any bundle |
| Scoring Administrator | `scoring.configure`, `scoring.adjust`, `submission.monitor`, `leaderboard.manage` | Can correct scores; cannot edit history; second approval required above 10% of the current leader's score and after publication |
| Venue Check-in Operator | `checkin.perform` | Minimal; check-in screen only |
| Auditor | `audit.read` | Read/export only |

An administrator may hold more than one bundle. `challenge.flag` is granted individually by a Super Administrator where flag custody is assigned. See [ADR-010](../decisions/ADR-010-ADMIN-PERMISSIONS.md) and [USER_ROLES_AND_PERMISSIONS.md](../product/USER_ROLES_AND_PERMISSIONS.md) §5.2.

### 7.3 Administrator rules

1. No role bypasses **self-action prohibitions**: no deciding own registration, adjusting own score or granting own permission.
2. Only Super Administrators (`admin.manage`) may grant or revoke roles or permissions; a user cannot grant themselves a permission.
3. A second authorised approval is required for score adjustments exceeding 10% of the current leader's score and for any adjustment made after results are published; the requester cannot approve their own request.
4. `audit.read` is restricted to Super Administrator and Auditor.
5. Flag access (`challenge.flag`) is separate from challenge management and is not granted merely by being an administrator.
6. MFA is mandatory for every administrator account.
7. Every permission grant/revoke is audited with actor, target, code and reason.
8. Revocation takes effect at the next request; security-critical revocation can invalidate the target's sessions.
9. An administrator who is also a competitor may compete as a competitor; administrative powers do not let them submit for others or alter their own score.

---

## 8. Unauthorized request handling

| Situation | Result | Note |
|---|---|---|
| No session | `401 NOT_AUTHENTICATED` | No body content |
| Expired session | `401 SESSION_EXPIRED` | |
| Guest calls competitor endpoint | `403 FORBIDDEN` | No hint of what the endpoint returns |
| Competitor calls admin endpoint | `403 FORBIDDEN` | |
| Admin without the specific code | `403 FORBIDDEN` | Do not name the missing permission to the client; log it |
| Own object hidden | `404` | Not `403`, to avoid existence disclosure |
| Rejected registration calls competitor endpoint | `403 NOT_ELIGIBLE` | |
| Direct object id of another user | `404` | |
| Service called without permission in a command/task | raises `PermissionDenied` | Services enforce, not only views |

Fail closed: if the permission lookup errors (for example the permission table is unavailable), deny with `503` or `500`, never allow.

---

## 9. Enforcement placement summary

| Check | Where | Cannot be bypassed by |
|---|---|---|
| Authentication | DRF authentication / middleware | — |
| Function permission | DRF permission class | New endpoint must declare a class; default is deny |
| Object ownership | Service | Management command / task calls the same service |
| State guard | Service | Any caller |
| Field filtering | Role-selected serialiser | Adding a field to a base serialiser does not add it to the guest serialiser |
| Administrative self-action | Service | Admin endpoint, batch endpoint, command |

---

## 10. Test matrix (minimum)

| Test | Expected |
|---|---|
| Anonymous → any protected endpoint | `401`, no content |
| Guest → submission, hint, attachment, unlock | `403`, no content, no points or access record besides a refusal |
| Guest → challenge detail | 200 guest shape; forbidden keys absent |
| Competitor A → registration/submission/ticket of B | `404` |
| Competitor submits with `user_id` of B | `400 UNEXPECTED_FIELD`, no solve |
| Admin without code → each `/admin/*` endpoint | `403` |
| Admin with `registration.review` → decision endpoint | `403` |
| Admin without `audit.read` (including most roles) → audit endpoints | `403` |
| Adjustments over 10% of the current leader's score or after publication without second approval | `403`/`409 APPROVAL_REQUIRED` |
| Requester approving own adjustment | `403 SELF_ACTION` |
| Admin deciding own registration | `403 SELF_ACTION` |
| Admin adjusting own score | `403 SELF_ACTION` |
| Admin self-grant | `403 SELF_GRANT` |
| Revoked permission → next request | `403` |
| Suspended account → next request | `401`/`403`, sessions invalidated |
| Rejected registration → competitor endpoints | `403 NOT_ELIGIBLE` |
| Service called directly with a low-privilege actor | `PermissionDenied` |

Full list: [SECURITY_TESTING.md](SECURITY_TESTING.md) AZ and GI groups.

---

## Related documents

- [Access control](ACCESS_CONTROL.md)
- [Roles and permissions](../product/USER_ROLES_AND_PERMISSIONS.md)
- [Authentication design](AUTHENTICATION_DESIGN.md)
- [API permissions](../api/API_PERMISSIONS.md)
- [ADR-010 Admin permissions](../decisions/ADR-010-ADMIN-PERMISSIONS.md)
