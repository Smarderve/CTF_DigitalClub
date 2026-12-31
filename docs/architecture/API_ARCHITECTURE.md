# API Architecture — KIUT Cyber CTF

The API is the contract between the React frontend and the Django backend. This document defines its organisation, conventions and per-area rules.

**Status:** approved baseline reflecting decisions D-01 to D-15 (accepted 2026-12-15). Endpoint paths may change during implementation. What must not change without an approved decision: versioning under `/api/v1/`, server-side authorisation on every protected endpoint, role-specific output, and the rule that the client never supplies scoring or identity fields.

---

## 1. Conventions

| Topic | Convention |
|---|---|
| Base path | `/api/v1/` |
| Format | JSON only (multipart only for file upload) |
| Naming | Plural nouns, kebab-case segments: `/challenges/`, `/registration-decisions/` |
| Methods | `GET` read, `POST` create/action, `PATCH` partial update, `PUT` full replace, `DELETE` remove |
| Versioning | URL path versioning. Breaking changes require a new major prefix. |
| Authentication | Django server-side session cookie on every protected request (D-02 accepted). No JWT or header token authentication |
| CSRF | Required on every state-changing request (`POST`/`PATCH`/`PUT`/`DELETE`) |
| Pagination | Cursor or page-number pagination with explicit page size caps on all list endpoints |
| Filtering | Explicit allow-listed query parameters only |
| Timestamps | ISO 8601 UTC in responses; event timezone provided separately |
| Errors | Uniform envelope (§3) |
| Idempotency | `POST` actions that create resources accept an idempotency key where a retry is plausible (registration submit, submission) |

## 2. Error envelope

```json
{
  "error": {
    "code": "CAPACITY_EXHAUSTED",
    "message": "Competitor seats for this university are full.",
    "details": { "university": "kiut", "audience": "competitor" },
    "request_id": "a1b2c3"
  }
}
```

Rules:

- `code` is stable and machine-readable. The frontend switches on `code`, not on `message`.
- `message` is safe to display and contains no internal detail.
- `details` contains field errors or safe context only.
- `request_id` supports support and log correlation.
- Never include: stack traces, SQL, flags, expected answers, other users' data, file paths, or whether an account exists.

| HTTP status | Use |
|---|---|
| `200` | Success |
| `201` | Created |
| `204` | Success, no body |
| `400` | Validation failure |
| `401` | Not authenticated, or session expired |
| `403` | Authenticated but not permitted (including guest hitting a competitor endpoint) |
| `404` | Not found, or existence intentionally hidden from this role |
| `409` | State conflict (already solved, already checked in, competition closed) |
| `429` | Rate limited, with `Retry-After` |
| `413` | Request body or upload too large |
| `500` | Server error, generic message only |

## 3. Authorisation pattern per endpoint

Every endpoint documents four things, and every implementation must satisfy them:

1. **Who may call it** (anonymous, any authenticated, competitor, guest, administrator with permission).
2. **Object-level rule** (row ownership, event scoping, registration status).
3. **State guard** (event state, challenge availability, ticket state).
4. **Output shape** (which serialiser the role receives).

## 4. API areas

### 4.1 Authentication — `/api/v1/auth/`

| Endpoint | Method | Who | Purpose | Key rules |
|---|---|---|---|---|
| `/auth/login` | POST | Anonymous | Authenticate | Rate limited per IP and per account; generic failure message; no account enumeration |
| `/auth/logout` | POST | Authenticated | End session | Server-side invalidation; CSRF protected |
| `/auth/session` | GET | Any | Return current user and event role | Never returns flags, permissions detail beyond what the UI needs |
| `/auth/password/change` | POST | Authenticated | Change password | Requires current password; invalidates other sessions |
| `/auth/password/reset` | POST | Anonymous | Request recovery | Always returns the same response; rate limited |
| `/auth/password/reset/confirm` | POST | Anonymous | Consume recovery token | Single use, time limited |
| `/auth/mfa/verify` | POST | Authenticated (admin) | Second factor | Rate limited; replay protected |

### 4.2 Accounts — `/api/v1/me/`

| Endpoint | Method | Who | Purpose |
|---|---|---|---|
| `/me` | GET, PATCH | Authenticated | View and update own profile |
| `/me/registrations` | GET | Authenticated | Own registration(s) and status |
| `/me/submissions` | GET | Competitor | Own attempt history |
| `/me/solves` | GET | Competitor | Own solves |
| `/me/score` | GET | Competitor | Own score, rank, breakdown from the ledger |
| `/me/ticket` | GET | Approved attendee | Own ticket |

Object-level rule: the path implies the actor. There is no `/users/{id}/score` for a competitor.

### 4.3 Events — `/api/v1/events/`

| Endpoint | Method | Who | Purpose |
|---|---|---|---|
| `/events/current` | GET | Any | Public event summary: name, schedule, state, rules, timezone |
| `/events/{id}` | GET | Any (public fields), staff (all fields) | Event detail |
| `/admin/events/{id}` | PATCH | `event.configure` | Update configuration |
| `/admin/events/{id}/transitions` | POST | `event.transition` | Move to another state, with reason |

State guard: transitions are validated server-side; an invalid transition returns `409` with the current state.

### 4.4 Registrations — `/api/v1/registrations/`

| Endpoint | Method | Who | Purpose | Key rules |
|---|---|---|---|---|
| `/registrations` | POST | Anonymous | Submit competitor or guest application | Capacity check + atomic reservation; duplicate application for the same event refused |
| `/registrations/{id}` | GET | Owner, or staff with `registration.review` | Status and submitted data | Owner sees own data only |
| `/registrations/{id}` | DELETE | Owner, before approval | Cancel application | Releases the slot per D-07 |
| `/admin/registrations` | GET | `registration.review` | Review queue | Filter by status, university, audience |
| `/admin/registrations/{id}/decision` | POST | `registration.decide` | Approve or reject | Reason required on rejection; audited; ticket issued on approval |
| `/admin/registrations/{id}/verification` | POST | `registration.review` | Record verification outcome | Separate from the decision |

Validation: email format and uniqueness per event, required fields per audience, allowed university, document type and size, registration number format if required.

### 4.5 Universities — `/api/v1/universities/`

| Endpoint | Method | Who | Purpose |
|---|---|---|---|
| `/universities` | GET | Any | Public list of participating universities (name only) |
| `/universities/capacity` | GET | Anonymous (during registration) | Remaining capacity feedback for a chosen university |
| `/admin/universities` | GET, POST | `university.manage` | List and create |
| `/admin/universities/{id}` | PATCH | `university.manage` | Edit |
| `/admin/universities/{id}/allocations` | GET, PATCH | `allocation.manage` | Read and update quotas with occupancy |

`/universities/capacity` returns aggregate capacity only. It must not leak applicant counts beyond what the product needs, and it is never the authority for admission.

### 4.6 Challenges — `/api/v1/challenges/`

Two distinct consumer shapes:

| Endpoint | Method | Who | Returns |
|---|---|---|---|
| `/challenges` | GET | Competitor | Published and available challenges with description, points, solve count, own solve state |
| `/challenges` | GET | Guest | The **same path**, guest serialiser: name, category, difficulty, points where public, solve count. No description, no files, no hints. |
| `/challenges/{slug}` | GET | Competitor | Full challenge detail |
| `/challenges/{slug}` | GET | Guest | Public detail only |
| `/challenges/{slug}/attachments/{id}` | GET | Competitor | File download, permission checked, no public URL |
| `/challenges/{slug}/hints` | GET | Competitor | Hints and access state |
| `/challenges/{slug}/hints/{id}/access` | POST | Competitor | Access a free hint within the per-challenge limit (D-06) |
| `/challenges/{slug}/stats` | GET | Any | Solve count, first blood, solve timeline |

Rules:

- The serialiser is chosen **before** the query result is serialised. Never post-filter a full object.
- A guest request to an attachment or hint endpoint returns `403`; nothing is included in the body.
- A challenge that is not available returns `404` to a competitor (existence is not disclosed) and is absent from the list.

### 4.7 Submissions — `/api/v1/submissions/`

| Endpoint | Method | Who | Purpose |
|---|---|---|---|
| `/submissions` | POST | Competitor | Submit a flag |
| `/submissions/{id}` | GET | Owner, or `submission.monitor` | Single attempt record |

Request body — exactly these fields:

```json
{ "challenge": "<slug-or-id>", "flag": "<string>" }
```

Anything else is rejected with `400` (`UNEXPECTED_FIELD`). In particular `user_id`, `points`, `score`, `solved`, `first_blood` and `submitted_at` are never accepted.

Pipeline (server order): authenticate → account active → registration approved → event accepting submissions → challenge available → rate limit → compare flag → create solve/ledger/first blood atomically → record attempt.

Responses:

| Outcome | Status | Code |
|---|---|---|
| Correct, first solve | `201` | `CORRECT` (+ `first_blood: true`) |
| Correct, challenge already solved | `200` | `ALREADY_SOLVED` (no points) |
| Incorrect | `200` or `202` | `INCORRECT` |
| Event not accepting | `409` | `COMPETITION_CLOSED` |
| Not eligible | `403` | `NOT_ELIGIBLE` |
| Too many attempts | `429` | `RATE_LIMITED` |

### 4.8 Scoring — `/api/v1/scoring/`

| Endpoint | Method | Who | Purpose |
|---|---|---|---|
| `/scoring/challenges/{slug}` | GET | Any | Current effective value and scoring mode |
| `/admin/scoring/ledger` | GET | `scoring.adjust` or `audit.read` | Ledger entries with filters |
| `/admin/scoring/adjustments` | POST | `scoring.adjust` | Post a correction with a mandatory reason |
| `/admin/scoring/configuration` | GET, PATCH | `scoring.configure` | Scoring mode and parameters |
| `/admin/scoring/first-blood` | GET | `scoring.adjust` | First-blood assignments and timing |

`POST /admin/scoring/adjustments` requires `{ competitor, challenge_or_event, amount_or_new_total, correction_type, reason }` and returns the new ledger entry. The previous value is read from the ledger, never from the request.

### 4.9 Leaderboard — `/api/v1/leaderboard/`

| Endpoint | Method | Who | Purpose |
|---|---|---|---|
| `/leaderboard` | GET | Any (per visibility config) | Current standings |
| `/leaderboard/activity` | GET | Any | Recent solves and first blood |
| `/leaderboard/challenges` | GET | Any | Per-challenge solve progress |
| `/admin/leaderboard/recalculate` | POST | `leaderboard.manage` | Rebuild the projection from the ledger |
| `/leaderboard/final` | GET | Any, after publication | Published final results |

The leaderboard response is paginated and never accepts ordering or score parameters from the client.

### 4.10 Tickets and check-in — `/api/v1/tickets/`, `/api/v1/checkin/`

| Endpoint | Method | Who | Purpose |
|---|---|---|---|
| `/me/ticket` | GET | Approved attendee | Own ticket payload and QR |
| `/admin/tickets/{id}/revoke` | POST | `ticket.manage` | Revoke with reason |
| `/admin/tickets/{id}/reissue` | POST | `ticket.manage` | Replace a ticket (D-11) |
| `/checkin/validate` | POST | `checkin.perform` | Validate a ticket reference and check the attendee in |
| `/checkin/lookup` | GET | `checkin.perform` | Manual lookup when a QR cannot be scanned |
| `/admin/checkin/stats` | GET | `checkin.perform` | Attended versus expected counts |

`POST /checkin/validate` takes only the ticket reference. It returns the attendee display name and audience on success, and a refusal reason otherwise.

### 4.11 Announcements — `/api/v1/announcements/`

| Endpoint | Method | Who | Purpose |
|---|---|---|---|
| `/announcements` | GET | Any (per visibility) | Published announcements |
| `/admin/announcements` | POST | `announcement.publish` | Create and publish |
| `/admin/announcements/{id}` | PATCH, DELETE | `announcement.publish` | Edit or unpublish |

### 4.12 Administration support — `/api/v1/admin/`

| Endpoint | Method | Who | Purpose |
|---|---|---|---|
| `/admin/overview` | GET | Any administrator | Event state, queue depth, submission rate |
| `/admin/permissions` | GET | `admin.manage` | Administrator accounts and their permissions |
| `/admin/permissions/{id}` | PATCH | `admin.manage` | Grant or revoke permissions |
| `/admin/audit` | GET | `audit.read` | Filtered audit log |
| `/admin/results/publish` | POST | `leaderboard.manage` | Publish final results snapshot |

## 5. Versioning and compatibility

- Additive changes (new optional field, new endpoint) are non-breaking and stay in `v1`.
- Removing or renaming a field, or changing a response type, requires `v2`.
- Deprecation: mark in the documentation, keep both versions working for the current event, remove after the event.
- The frontend pins the version it uses; it does not auto-upgrade.

## 6. Abuse controls per area

| Area | Control |
|---|---|
| `/auth/login` | Per-IP and per-account limits, progressive delay, lockout, audit of failures |
| `/auth/password/reset` | Per-IP and per-email limits; identical response for known and unknown accounts |
| `/registrations` | Per-IP limits; duplicate detection; CAPTCHA or equivalent only if abuse is observed |
| `/submissions` | Per-competitor and per-challenge limits; global submission ceiling per event if needed |
| `/checkin/validate` | Per-operator limits; failed attempts logged |
| `/leaderboard` | Coarse limits and caching to survive spectator load |
| Everything | Restricted CORS, request size limits, allow-listed filters, pagination caps |

DRF throttling is a first layer. The cache-backed throttle is not atomic, so concurrent requests can exceed the limit. Coarse protection belongs at the reverse proxy as well.

## 7. Open API decisions

| Topic | Reference |
|---|---|
| Session cookie authentication and CSRF | Resolved — D-02 accepted |
| Update transport for notifications and activity | Resolved — D-08 updated 2026-12-31: authenticated SSE `/api/v1/notifications/stream/` with per-user delivery, after-commit dispatch and Last-Event-ID replay; HTTP remains for history, read actions, preferences and controlled recovery; leaderboard endpoints remain transport-independent |
| Public visibility of competitor names and university on the leaderboard | Resolved — D-13 accepted: display name and university, genuine opt-out, consecutive public ranks |
| Scoreboard freeze effect on public endpoints | Resolved — D-14 accepted: default OFF; hides live leaderboard and live solve feed from competitors and guests; submissions continue |
| Whether an idempotency key is required for submissions | Implementation detail, confirm before coding |
| Exact pagination style | Implementation detail |
| Registration of a person without a university | Open owner decision D-16 |

## Related documents

- [API specification](../api/API_SPECIFICATION.md) — endpoint-level request/response contract
- [API permissions](../api/API_PERMISSIONS.md) — endpoint permission matrix
- [API error conventions](../api/API_ERROR_CONVENTIONS.md) — envelope, status codes, code catalogue
- [Backend architecture](BACKEND_ARCHITECTURE.md) · [Backend design](BACKEND_DESIGN.md)
- [Frontend architecture](FRONTEND_ARCHITECTURE.md) · [Frontend design](FRONTEND_DESIGN.md)
- [Access control](../security/ACCESS_CONTROL.md) · [Authorization design](../security/AUTHORIZATION_DESIGN.md)
- [Security architecture](../security/SECURITY_ARCHITECTURE.md)
- [Requirements](../product/REQUIREMENTS.md)
