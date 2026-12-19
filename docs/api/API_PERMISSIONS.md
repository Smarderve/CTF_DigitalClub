# API Permissions — KIUT Cyber CTF

The endpoint-by-endpoint permission matrix. It is the API view of [USER_ROLES_AND_PERMISSIONS.md](../product/USER_ROLES_AND_PERMISSIONS.md); the canonical permission codes and role model live there. Mechanism: [ACCESS_CONTROL.md](../security/ACCESS_CONTROL.md) and [AUTHORIZATION_DESIGN.md](../security/AUTHORIZATION_DESIGN.md).

**Status:** approved baseline. The permission codes and eight role bundles are accepted as D-10 (2026-12-15). No endpoint exists.

---

## 1. Permission codes

Codes are `area.action`. They are constants in the backend; only the 20 codes below exist unless the owner approves a change (D-10).

| Code | Grants |
|---|---|
| `event.configure` | Create/edit events, schedule, rules, visibility, scoring mode default |
| `event.transition` | Move an event between states |
| `university.manage` | Create and edit universities |
| `allocation.manage` | Set competitor and guest limits per university |
| `registration.review` | Read applications, documents; record verification |
| `registration.decide` | Approve or reject registrations |
| `participant.manage` | Suspend, reactivate, deactivate participant accounts |
| `challenge.manage` | Create, edit, publish, unpublish, archive challenges and categories |
| `challenge.file` | Upload, replace, delete challenge attachments |
| `challenge.flag` | Set or rotate flags and matching rules |
| `hint.manage` | Create, edit, delete free hints; configure per-challenge hint access limits (D-06) |
| `scoring.configure` | Set scoring mode and dynamic parameters |
| `scoring.adjust` | Post ledger corrections; read ledger and first blood |
| `submission.monitor` | Read submission attempts and abuse signals |
| `leaderboard.manage` | Recalculate projection, hide/restore competitors, publish results |
| `announcement.publish` | Create, publish, edit, unpublish announcements |
| `ticket.manage` | Issue, revoke, reissue tickets |
| `checkin.perform` | Validate tickets and record check-in at the venue |
| `audit.read` | Read and export the audit log |
| `admin.manage` | Grant and revoke administrative permissions |

`any administrator` means the user holds at least one active `AdministratorPermission` row for the event (or a global row) and has satisfied MFA.

---

## 2. Consumer groups

| Group | Definition |
|---|---|
| `Anon` | No authenticated session |
| `Auth` | Any authenticated account in `ACTIVE` state |
| `Guest` | `Auth` + approved `GUEST` registration for the event |
| `Competitor` | `Auth` + approved `COMPETITOR` registration for the event |
| `Admin(code)` | `Auth` + active administrative grant for the code (event-scoped or global) + MFA satisfied |
| `Admin(any)` | `Auth` + any active administrative grant + MFA satisfied |
| `Owner` | The authenticated user is the owner of the target object |

Role checks for `Guest`/`Competitor` are event-scoped: `registrations.role_for_event(user, event)`.

---

## 3. Endpoint matrix

Legend: ✓ allowed · ✗ refused · (own) own object only · (review) `registration.review` · **bold** = function-level permission class required.

### 3.1 Authentication and account

| Endpoint | Anon | Auth | Guest | Competitor | Admin |
|---|---|---|---|---|---|
| `POST /auth/login` | ✓ | ✗ | ✗ | ✗ | ✗ |
| `POST /auth/logout` | ✗ | ✓ | ✓ | ✓ | ✓ |
| `GET /auth/session` | ✓ (returns 401) | ✓ | ✓ | ✓ | ✓ |
| `POST /auth/password/change` | ✗ | ✓ | ✓ | ✓ | ✓ |
| `POST /auth/password/reset` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `POST /auth/password/reset/confirm` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `POST /auth/email/verify` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `POST /auth/mfa/verify` | ✗ | ✓ (mid-login) | ✓ | ✓ | ✓ |
| `GET /me` | ✗ | ✓ | ✓ | ✓ | ✓ |
| `PATCH /me` | ✗ | ✓ | ✓ | ✓ | ✓ |
| `GET /me/registrations` | ✗ | ✓ (own) | ✓ (own) | ✓ (own) | ✓ (own) |
| `GET /me/submissions` | ✗ | ✗ | ✗ | ✓ (own) | ✓ (own, if competitor) |
| `GET /me/solves` | ✗ | ✗ | ✗ | ✓ (own) | ✓ (own, if competitor) |
| `GET /me/score` | ✗ | ✗ | ✗ | ✓ (own) | ✓ (own, if competitor) |
| `GET /me/ticket` | ✗ | ✗ | ✓ (own) | ✓ (own) | ✓ (own) |

### 3.2 Public event, universities, registration

| Endpoint | Anon | Guest | Competitor | Admin |
|---|---|---|---|---|
| `GET /events/current` | ✓ | ✓ | ✓ | ✓ |
| `GET /events/{id}` | ✓ (public fields) | ✓ | ✓ | ✓ |
| `GET /announcements` | ✓ (PUBLIC only) | ✓ | ✓ | ✓ |
| `GET /universities` | ✓ | ✓ | ✓ | ✓ |
| `GET /universities/capacity` | ✓ (registration open) | ✓ | ✓ | ✓ |
| `POST /registrations` | ✓ (registration open) | ✗ | ✗ | ✗ |
| `GET /registrations/{id}` | ✗ | ✓ (own) | ✓ (own) | ✓ (review) |
| `DELETE /registrations/{id}` | ✗ | ✓ (own, pre-approval) | ✓ (own, pre-approval) | ✗ (use admin override) |
| `GET /admin/registrations` | ✗ | ✗ | ✗ | **`registration.review`** |
| `GET /admin/registrations/{id}` | ✗ | ✗ | ✗ | **`registration.review`** |
| `GET /admin/registrations/{id}/documents/{doc_id}` | ✗ | ✗ | ✗ | **`registration.review`** |
| `POST /admin/registrations/{id}/verification` | ✗ | ✗ | ✗ | **`registration.review`** |
| `POST /admin/registrations/{id}/decision` | ✗ | ✗ | ✗ | **`registration.decide`** (not own application) |
| `POST /admin/registrations/batch-decision` | ✗ | ✗ | ✗ | **`registration.decide`** (not own application) |

### 3.3 Challenges and hints

| Endpoint | Anon | Guest | Competitor | Admin |
|---|---|---|---|---|
| `GET /challenges` | ✗ | ✓ (public shape) | ✓ (competitor shape) | ✓ (competitor shape or admin) |
| `GET /challenges/{slug}` | ✗ | ✓ (public shape) | ✓ (when open) | ✓ |
| `GET /challenges/{slug}/attachments/{id}` | ✗ | ✗ | ✓ (when open) | ✓ (`challenge.file`) |
| `GET /challenges/{slug}/hints` | ✗ | ✗ | ✓ | ✓ (`hint.manage`) |
| `POST /challenges/{slug}/hints/{id}/access` | ✗ | ✗ | ✓ | ✗ (administrators manage hints, not competitor hint access) |
| `GET /challenges/{slug}/stats` | ✓ (if public) | ✓ | ✓ | ✓ |
| `/admin/categories*` (all methods) | ✗ | ✗ | ✗ | **`challenge.manage`** |
| `/admin/challenges*` (create/edit/publish/availability/archive) | ✗ | ✗ | ✗ | **`challenge.manage`** |
| `/admin/challenges/{id}/attachments*` | ✗ | ✗ | ✗ | **`challenge.file`** |
| `GET/PUT /admin/challenges/{id}/flags` | ✗ | ✗ | ✗ | **`challenge.flag`** |
| `/admin/challenges/{id}/hints*` | ✗ | ✗ | ✗ | **`hint.manage`** |

### 3.4 Submissions, scoring and events administration

| Endpoint | Anon | Guest | Competitor | Admin |
|---|---|---|---|---|
| `POST /submissions` | ✗ | ✗ | ✓ | ✓ only if also an approved competitor (own attempt) |
| `GET /submissions/{id}` | ✗ | ✗ | ✓ (own) | **`submission.monitor`** |
| `GET /me/submissions` | ✗ | ✗ | ✓ (own) | ✓ (own) |
| `GET /admin/submissions` | ✗ | ✗ | ✗ | **`submission.monitor`** |
| `GET /scoring/challenges/{slug}` | ✓ (public value) | ✓ | ✓ | ✓ |
| `GET /admin/scoring/ledger*` | ✗ | ✗ | ✗ | **`scoring.adjust`** or **`audit.read`** |
| `POST /admin/scoring/adjustments` | ✗ | ✗ | ✗ | **`scoring.adjust`** (not own score) |
| `GET/PATCH /admin/scoring/configuration` | ✗ | ✗ | ✗ | **`scoring.configure`** |
| `GET /admin/scoring/first-blood` | ✗ | ✗ | ✗ | **`scoring.adjust`** |
| `POST /admin/events` | ✗ | ✗ | ✗ | **`event.configure`** |
| `GET /admin/events` / `GET /admin/events/{id}` | ✗ | ✗ | ✗ | **`Admin(any)`** (operational view) |
| `PATCH /admin/events/{id}` | ✗ | ✗ | ✗ | **`event.configure`** |
| `POST /admin/events/{id}/transitions` | ✗ | ✗ | ✗ | **`event.transition`** |
| `/admin/announcements*` | ✗ | ✗ | ✗ | **`announcement.publish`** |

### 3.5 Leaderboard, tickets, check-in, audit

| Endpoint | Anon | Guest | Competitor | Admin |
|---|---|---|---|---|
| `GET /leaderboard` | ✓ (per visibility) | ✓ | ✓ | ✓ |
| `GET /leaderboard/activity` | ✓ (per visibility) | ✓ | ✓ | ✓ |
| `GET /leaderboard/challenges` | ✓ (per visibility) | ✓ | ✓ | ✓ |
| `GET /leaderboard/final` | ✓ (after publication) | ✓ | ✓ | ✓ |
| `POST /admin/leaderboard/recalculate` | ✗ | ✗ | ✗ | **`leaderboard.manage`** |
| `POST /admin/leaderboard/visibility` | ✗ | ✗ | ✗ | **`leaderboard.manage`** |
| `POST /admin/results/publish` | ✗ | ✗ | ✗ | **`leaderboard.manage`** |
| `POST /admin/universities` / `PATCH /admin/universities/{id}` | ✗ | ✗ | ✗ | **`university.manage`** |
| `GET/PATCH /admin/universities/{id}/allocations` | ✗ | ✗ | ✗ | **`allocation.manage`** |
| `POST /admin/tickets/{id}/revoke` | ✗ | ✗ | ✗ | **`ticket.manage`** |
| `POST /admin/tickets/{id}/reissue` | ✗ | ✗ | ✗ | **`ticket.manage`** |
| `GET /admin/tickets` | ✗ | ✗ | ✗ | **`ticket.manage`** or **`checkin.perform`** |
| `POST /checkin/validate` | ✗ | ✗ | ✗ | **`checkin.perform`** |
| `GET /checkin/lookup` | ✗ | ✗ | ✗ | **`checkin.perform`** |
| `GET /admin/checkin/stats` | ✗ | ✗ | ✗ | **`checkin.perform`** |
| `GET /admin/overview` | ✗ | ✗ | ✗ | **`Admin(any)`** |
| `GET /admin/permissions` | ✗ | ✗ | ✗ | **`admin.manage`** |
| `POST /admin/permissions` | ✗ | ✗ | ✗ | **`admin.manage`** (not self) |
| `PATCH /admin/permissions/{id}` | ✗ | ✗ | ✗ | **`admin.manage`** |
| `GET /admin/audit` | ✗ | ✗ | ✗ | **`audit.read`** |
| `GET /admin/audit/export` | ✗ | ✗ | ✗ | **`audit.read`** |
| `POST /admin/participants/{id}/suspend` | ✗ | ✗ | ✗ | **`participant.manage`** |
| `POST /admin/participants/{id}/reactivate` | ✗ | ✗ | ✗ | **`participant.manage`** |

Notes:

- `GET /admin/events` and `/admin/overview` require only an active administrative grant; they return aggregate operational data only, no secrets or personal documents.
- A competitor who is also an administrator still submits flags as a competitor in their own right; administration endpoints never submit for others.
- The `POST /admin/registrations/{id}/decision` and `POST /admin/scoring/adjustments` endpoints refuse when the actor is the subject (`SELF_DECISION` / `SELF_ADJUSTMENT`).

---

## 4. Object-level rules

| Object | Rule |
|---|---|
| Registration | Owner or `registration.review`; others `404` |
| Registration document | Only `registration.review`; each access audited |
| Submission | Owner or `submission.monitor`; others `404` |
| Challenge attachment | Competitor with approved registration + challenge open; admin with `challenge.file`; guests `403` |
| Hint | Competitor; access records are per user; guests refused; free in the first release (D-06) |
| Score ledger | Owner (own entries via `/me/score`), `scoring.adjust`, or `audit.read` |
| Ticket | Owner for `/me/ticket`; operators only through `/checkin/*` by reference; `ticket.manage` for revoke/reissue |
| Audit entry | `audit.read` only |
| Permission grant | `admin.manage`; a user cannot modify their own grant |

Implementation rule: resolve the subject from the session, never from a request body id; ownership checks live inside the service; return `404` where revealing existence is sensitive.

---

## 5. Rate limits (initial implementation values)

| Endpoint group | Limit | Backing store |
|---|---|---|
| `POST /auth/login` | Per IP and per account: burst + sustained; temporary lockout | Database counters (`login_attempts`) + proxy limits |
| `POST /auth/password/reset` | Per IP and per email; identical responses | Database + throttle |
| `POST /registrations` | Per IP per hour; duplicate detection | Database + proxy |
| `GET /universities/capacity` | Per IP per minute | Throttle |
| `POST /submissions` | Per competitor per challenge (for example 10 per minute with burst 5) and per competitor overall | Database counter + DRF throttle first layer |
| `POST /challenges/{slug}/hints/{id}/access` | Per competitor per minute | Throttle |
| `POST /checkin/validate` | Per operator per minute; failed attempts logged | Database + throttle |
| `GET /checkin/lookup` | Per operator per minute | Throttle |
| `GET /leaderboard*` | Per IP per minute (coarse) + caching | Proxy + cache (optional Redis) |
| Admin mutations | Per administrator per minute | Throttle |

DRF throttling is not atomic and is not a complete defence; durable limits for authentication and submissions are stored in the database, and coarse limits belong at the reverse proxy.

---

## 6. Enforcement checklist for every new endpoint

1. Explicit DRF permission class (project default is deny).
2. Event-scoped role check where the resource is participant data.
3. Explicit administrative permission code where admin-only.
4. Object-level check inside the service.
5. State guard inside the service.
6. Role-selected serialiser chosen before serialisation.
7. Audit entry for privileged or security-relevant actions.
8. Test: each role that must be refused gets `401`/`403`/`404` with no protected content.

---

## Related documents

- [API specification](API_SPECIFICATION.md)
- [API error conventions](API_ERROR_CONVENTIONS.md)
- [Roles and permissions](../product/USER_ROLES_AND_PERMISSIONS.md)
- [Access control](../security/ACCESS_CONTROL.md)
- [Authorization design](../security/AUTHORIZATION_DESIGN.md)
