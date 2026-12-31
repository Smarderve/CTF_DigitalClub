# API Specification — KIUT Cyber CTF

The detailed contract between the React frontend and the Django backend. It extends [API_ARCHITECTURE.md](../architecture/API_ARCHITECTURE.md) with request and response shapes, validation and security notes for every endpoint area.

**Status:** approved baseline reflecting decisions D-01 to D-15 (accepted 2026-12-15). No endpoint is implemented; paths may still change during implementation. These rules are fixed unless an approved decision changes them: base path `/api/v1/`, server-side authorisation on every protected endpoint, role-selected response shapes, and the client never supplies identity, score, rank or solved state.

Related documents: [API permissions](API_PERMISSIONS.md) · [API error conventions](API_ERROR_CONVENTIONS.md) · [Authentication design](../security/AUTHENTICATION_DESIGN.md) · [Authorization design](../security/AUTHORIZATION_DESIGN.md)

---

## 1. Conventions

| Topic | Rule |
|---|---|
| Base path | `/api/v1/` |
| Format | JSON (`application/json`); `multipart/form-data` only for uploads |
| Naming | Plural nouns, kebab-case path segments |
| Methods | `GET` read · `POST` create/action · `PATCH` partial update · `PUT` replace · `DELETE` remove |
| Authentication | Django server-side session cookie on every protected endpoint (D-02 accepted). No JWT or header token authentication. Identity is always taken from the authenticated session, never from the request body |
| CSRF | Required on every state-changing request (`POST`/`PATCH`/`PUT`/`DELETE`) with a valid CSRF token |
| Time | ISO 8601 UTC (`2026-12-15T10:00:00Z`); the event timezone is provided separately |
| IDs | Events and challenges by `slug` in public URLs where possible; tickets by opaque `reference`; no sequential user or registration ids in public links |
| Pagination | Cursor or page-number pagination with a maximum page size (default 20, max 100). List responses include `results`, `next`, `previous`/`next_cursor`, `count` |
| Filtering | Allow-listed query parameters only; unknown parameters are ignored or rejected (see §2) |
| Sorting | Server-defined sort order per endpoint; client `order_by` is not accepted on leaderboard or scoring endpoints |
| Idempotency | `POST /registrations` and `POST /submissions` accept an optional `Idempotency-Key` header; a repeated key with the same body returns the original result instead of creating a second record |
| Response envelope | Success: resource JSON directly or `{ "results": [...] }`. Errors: the uniform error envelope ([API_ERROR_CONVENTIONS.md](API_ERROR_CONVENTIONS.md)) |
| Rate limits | `429` with `Retry-After`; limits per [API permissions](API_PERMISSIONS.md) §5 |

### 1.1 Common validation error shape

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Some fields are invalid.",
    "details": {
      "fields": {
        "email": ["Enter a valid email address."],
        "university": ["This university is not open for registration."]
      }
    },
    "request_id": "req_01HZX..."
  }
}
```

### 1.2 Common response objects

| Object | Fields |
|---|---|
| `EventSummary` | `id`, `slug`, `name`, `state`, `timezone`, `registration_opens_at`, `registration_closes_at`, `starts_at`, `ends_at`, `rules_text` (where public) |
| `SessionInfo` | `user: { id, email, display_name }`, `account_state`, `event_role` (`COMPETITOR` \| `GUEST` \| `null`), `event_id`, `permissions: [code, ...]` (administrators only) |
| `ChallengePublic` | `slug`, `name`, `category`, `difficulty`, `points` (where public), `solve_count`, `first_blood` (`display_name` or null, per D-13) |
| `ChallengeCompetitor` | `ChallengePublic` + `description`, `attachments: [{ id, filename, size_bytes, content_type }]`, `hints: [{ id, order, accessed, cost_points: null }]` (free hints, D-06), `solved` (server-computed boolean), `solved_at` |
| `ErrorEnvelope` | `{ error: { code, message, details, request_id } }` |

Shapes are selected **before** serialisation. A guest payload has no key named `description`, `hints`, `attachments`, `flag` or `expected_answer`.

---

## 2. Authentication — `/api/v1/auth/`

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/auth/login` | Anonymous | Authenticate with email and password |
| POST | `/auth/logout` | Authenticated | End the current session server-side |
| GET | `/auth/session` | Any | Return the current session, event role and permission summary |
| POST | `/auth/password/change` | Authenticated | Change own password |
| POST | `/auth/password/reset` | Anonymous | Request a recovery email |
| POST | `/auth/password/reset/confirm` | Anonymous | Consume a recovery token and set a new password |
| POST | `/auth/mfa/verify` | Administrator mid-login | Verify the second factor |
| POST | `/auth/email/verify` | Anonymous with token | Verify the email address |

### POST `/auth/login`

**Request**

```json
{ "email": "student@example.ac.tz", "password": "••••••••" }
```

| Field | Type | Required | Validation |
|---|---|---|---|
| `email` | string | yes | Email format; trimmed and lower-cased before lookup |
| `password` | string | yes | Non-empty; length cap 1024 |

**Responses**

- `200` `SessionInfo` (and `Set-Cookie` session id: `HttpOnly`, `Secure`, `SameSite=Lax`; session key rotated on login). If the account is an administrator without a satisfied second factor, `200` with `{ "mfa_required": true, "challenge_token": "..." }` and no privileged session yet (MFA is mandatory for every administrator, D-02/D-10).
- `401` `INVALID_CREDENTIALS` — identical for unknown email and wrong password.
- `403` `ACCOUNT_NOT_VERIFIED` (explicit message so the user can verify email) or `ACCOUNT_INACTIVE` (generic).
- `429` `RATE_LIMITED` with `Retry-After`.

**Validation and security:** rate limited per IP and per account before password verification; dummy hash comparison for unknown accounts; CSRF protected (prevents login CSRF); failed attempts audited with hashed identifier, never the password; no account enumeration.

### GET `/auth/session`

**Response `200`**

```json
{
  "user": { "id": 42, "email": "student@example.ac.tz", "display_name": "A. Solver" },
  "account_state": "ACTIVE",
  "event_id": 3,
  "event_role": "COMPETITOR",
  "permissions": []
}
```

`401` when no valid session. Anonymous visitors should be handled as a normal `401`, not an error page.

Other auth endpoints:

| Endpoint | Request | Success response | Key errors |
|---|---|---|---|
| `POST /auth/logout` | empty body | `204` | `401` |
| `POST /auth/password/change` | `current_password`, `new_password` | `204` | `400` weak password, `401`, `403` wrong current password, `429` |
| `POST /auth/password/reset` | `email` | `202` always (same body for known and unknown email) | `429` |
| `POST /auth/password/reset/confirm` | `token`, `new_password` | `204` | `400` invalid/expired token, weak password |
| `POST /auth/mfa/verify` | `challenge_token`, `code` | `200` `SessionInfo` | `400` invalid code, `429` |
| `POST /auth/email/verify` | `token` | `200` `{ verified: true }` | `400` invalid/expired token |

---

## 3. Accounts — `/api/v1/me/`

All endpoints require an authenticated session. The path implies the actor; there is no endpoint that takes another user's id for these resources.

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/me` | Authenticated | Own profile and account data |
| PATCH | `/me` | Authenticated | Update display name, preferred language, public leaderboard opt-out |
| GET | `/me/registrations` | Authenticated | Own registration(s) and status |
| GET | `/me/submissions` | Competitor | Own attempt history (paginated) |
| GET | `/me/solves` | Competitor | Own solves with points awarded |
| GET | `/me/score` | Competitor | Own total, rank, breakdown from ledger |
| GET | `/me/ticket` | Approved attendee | Own ticket and QR payload |

### PATCH `/me`

**Request (any subset)**

```json
{ "display_name": "SolverOne", "preferred_language": "en", "leaderboard_opt_out": false }
```

**Rules:** email is not editable here (changing login email requires a separate verification flow, not in the first API version); `full_name` changes are allowed but audit-recorded. `leaderboard_opt_out: true` removes the competitor from the public leaderboard and public solve feed while keeping their points and internal standing (D-13). Phone number is not collected by default (D-05). A change to the opt-out flag is audit-recorded. Response `200` with the updated profile. Errors: `400 VALIDATION_ERROR`, `401`, `429`.

### GET `/me/score`

```json
{
  "event_id": 3,
  "total_score": 750,
  "rank": 4,
  "solved_count": 3,
  "entries": [
    { "id": 91, "challenge": "web-01", "entry_type": "SOLVE", "points_delta": 300, "cause": "SOLVE", "created_at": "2026-12-15T10:04:00Z" }
  ]
}
```

The total is computed from the ledger on the server. The frontend never adds points locally.

### GET `/me/ticket`

```json
{
  "reference": "tK9x...128-bit-opaque...",
  "status": "VALID",
  "event": { "name": "KIUT Cyber CTF 2027", "starts_at": "..." },
  "attendee": { "display_name": "A. Solver", "audience": "COMPETITOR" },
  "checked_in_at": null
}
```

Only the ticket owner may read this. `404` if the user has no approved registration for the current event.

---

## 4. Events and announcements — `/api/v1/events/`, `/api/v1/announcements/`

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/events/current` | Any | Current event public summary |
| GET | `/events/{id}` | Any (public fields) | Event detail |
| GET | `/announcements` | Any (visibility-filtered) | Published announcements |
| GET | `/admin/events` | Authenticated administrator | List events (operational fields) |
| POST | `/admin/events` | `event.configure` | Create an event |
| GET | `/admin/events/{id}` | Authenticated administrator | Full event configuration |
| PATCH | `/admin/events/{id}` | `event.configure` | Update configuration and schedule |
| POST | `/admin/events/{id}/transitions` | `event.transition` | Move to another state |
| POST | `/admin/announcements` | `announcement.publish` | Create/publish announcement |
| PATCH | `/admin/announcements/{id}` | `announcement.publish` | Edit or unpublish |
| DELETE | `/admin/announcements/{id}` | `announcement.publish` | Unpublish (soft) |

### POST `/admin/events/{id}/transitions`

**Request**

```json
{ "to_state": "ACTIVE", "reason": "Competition starts on schedule" }
```

**Validation:** `to_state` must be a canonical state and an allowed transition from the current state; guards from [COMPETITION_LIFECYCLE.md](../product/COMPETITION_LIFECYCLE.md) §3 must pass.

**Responses:** `200` with `{ id, state, previous_state, transitioned_at }`; `409 INVALID_TRANSITION` with `details.current_state`; `422 TRANSITION_GUARD_FAILED` with `details.blocking` (list of guard failures); `403` without `event.transition`.

### PATCH `/admin/events/{id}`

Accepts configuration fields: `name`, `timezone`, `registration_opens_at`, `registration_closes_at`, `starts_at`, `ends_at`, `freeze_at`, `checkin_opens_at`, `checkin_closes_at`, `scoring_mode_default`, `visibility`, `rules_text`, `settings`. Rejected from the client: `state` (use transitions) and any derived field. Every change is audited with before/after values.

---

## 5. Universities — `/api/v1/universities/`

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/universities` | Any | Active participating universities (name and short name only) |
| GET | `/universities/capacity?university={id}&audience={competitor\|guest}` | Anonymous | Aggregate availability for the current registration event |
| GET | `/admin/universities` | `university.manage` | List universities with status |
| POST | `/admin/universities` | `university.manage` | Create a university |
| PATCH | `/admin/universities/{id}` | `university.manage` | Edit university |
| GET | `/admin/universities/{id}/allocations` | `allocation.manage` | Allocations with occupancy for an event |
| PATCH | `/admin/universities/{id}/allocations` | `allocation.manage` | Set limits for an event |

### GET `/universities/capacity`

**Response `200`**

```json
{
  "university": 7,
  "audience": "competitor",
  "available": true,
  "guest_available": true
}
```

The endpoint returns availability, **not** exact reservation counts. It is a convenience for the form; the reservation at submit time is the authority. Rate limited; returns `404` for a university not configured for the active registration event.

### PATCH `/admin/universities/{id}/allocations`

**Request**

```json
{
  "event_id": 3,
  "competitor_limit": 5,
  "guest_limit": 10,
  "force": false,
  "reason": null
}
```

**Validation:** non-negative integer or `null` (unlimited; guest limit only under the default policy); if a limit is below the current reserved count, the request is refused with `409 ALLOCATION_BELOW_RESERVED` unless `force: true` with a non-empty `reason`. Changing a limit is audited. Response `200` with the allocation including `competitor_reserved`, `guest_reserved`, and computed `available`.

---

## 6. Registrations — `/api/v1/registrations/`

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/registrations` | Anonymous | Submit a competitor or guest application |
| GET | `/registrations/{id}` | Owner, or `registration.review` | Status and submitted data |
| DELETE | `/registrations/{id}` | Owner before approval | Cancel application (releases slot per D-07) |
| GET | `/admin/registrations` | `registration.review` | Review queue with filters |
| GET | `/admin/registrations/{id}` | `registration.review` | Application detail and documents |
| GET | `/admin/registrations/{id}/documents/{doc_id}` | `registration.review` | Stream an uploaded document (audited) |
| POST | `/admin/registrations/{id}/verification` | `registration.review` | Record a verification outcome |
| POST | `/admin/registrations/{id}/decision` | `registration.decide` | Approve or reject |
| POST | `/admin/registrations/batch-decision` | `registration.decide` | Approve or reject a list (each item audited) |

### POST `/registrations`

Creates the pending account (when the email is new) and the application in one transaction.

**Request (competitor)**

```json
{
  "event": "kiut-cyber-ctf-2027",
  "audience": "COMPETITOR",
  "full_name": "Amina Juma",
  "email": "amina@example.ac.tz",
  "password": "••••••••••",
  "university": 7,
  "registration_number": "KIUT/BCS/2024/0123",
  "display_name": "amina",
  "consent": true
}
```

**Request (guest)**

```json
{
  "event": "kiut-cyber-ctf-2027",
  "audience": "GUEST",
  "full_name": "Baraka Mwita",
  "email": "baraka@example.ac.tz",
  "password": "••••••••••",
  "university": 7,
  "consent": true
}
```

**Field rules (D-05 accepted):** required for competitors: full name, email, password, university, student ID or registration number (`registration_number`), consent. Required for guests: full name, email, password, university, consent. College/faculty, department, year of study, academic programme and phone are not collected. `document` is accepted only when the event specifically requires an identity document. Rejected fields: `status`, `role`, any quota value, and the removed default fields. Registration for a person without a university is **open owner decision D-16**; no path is invented here. If the caller has no session and the email already belongs to an account, the request is refused with `409 EMAIL_ACCOUNT_EXISTS`; the applicant logs in and submits the registration from the session, where `password` is omitted.

**Responses**

- `201` `{ "id": 55, "audience": "COMPETITOR", "status": "SLOT_RESERVED", "next_step": "verify_email" }` (or `UNDER_REVIEW` when the queue is immediate).
- `409 COMPETITOR_CAPACITY_FULL` with `details: { university: 7, guest_available: true|false }` — the UI offers guest registration if `guest_available`; the request is not retried as a competitor.
- `409 ALL_CAPACITY_FULL` with `details: { university: 7, contact_route: "..." }` — the frontend displays the full message and contact route.
- `409 DUPLICATE_REGISTRATION` — this email already has a registration for the event.
- `409 EMAIL_ACCOUNT_EXISTS` — this email already belongs to an account; log in and submit from the session.
- `409 DUPLICATE_REGISTRATION_NUMBER` — competitor number already used for this university.
- `400 VALIDATION_ERROR` — field errors.
- `429 RATE_LIMITED`.

**Security:** the slot reservation is atomic and inside the same transaction as the registration insert; the frontend capacity display is not trusted; response shapes do not reveal other applicants.

### POST `/admin/registrations/{id}/decision`

**Request**

```json
{ "decision": "APPROVED", "reason": "Student ID verified", "override": false }
```

`decision` ∈ `APPROVED`, `REJECTED`. `reason` is mandatory for `REJECTED`. `override: true` is allowed only for reversing a previously decided registration with `registration.decide`, and requires a reason.

**Responses:** `200` `{ id, status, decided_at, ticket_issued: true }`; `403`; `404`; `409 ALREADY_DECIDED`; `409 NOT_IN_REVIEW`; `403 SELF_DECISION` (applicant is the actor). Effects (status, ticket issue, audit) commit together; notification is queued after commit. Approval does not activate an unverified account; activation follows email verification or an audited force-activate by an administrator with `participant.manage`.

### POST `/admin/registrations/{id}/verification`

**Request**

```json
{ "verification_type": "DOCUMENT", "outcome": "PASSED", "notes": "Name matches student ID" }
```

**Responses:** `201` with the verification record; `403`, `404`, `400`.

### GET `/admin/registrations`

**Query:** `status`, `audience`, `university`, `event`, `waiting_days`, `page`, `page_size`. Response paginated list with id, applicant display name, audience, university, status, submitted_at, waiting time. Documents are not listed in the queue response; they are streamed only from the detail document endpoint.

---

## 7. Challenges — `/api/v1/challenges/`

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/challenges` | Competitor or guest (different shape) | Challenge list for the event |
| GET | `/challenges/{slug}` | Competitor or guest (different shape) | Challenge detail |
| GET | `/challenges/{slug}/attachments/{id}` | Competitor | Download an attachment |
| GET | `/challenges/{slug}/hints` | Competitor | Hints and access state |
| POST | `/challenges/{slug}/hints/{id}/access` | Competitor | Access a free hint within the per-challenge limit (D-06) |
| GET | `/challenges/{slug}/stats` | Any | Solve count, first blood, solve timeline |
| GET | `/admin/categories` | `challenge.manage` | List categories |
| POST | `/admin/categories` | `challenge.manage` | Create category |
| PATCH | `/admin/categories/{id}` | `challenge.manage` | Rename/reorder/deactivate |
| DELETE | `/admin/categories/{id}` | `challenge.manage` | Delete if empty |
| GET | `/admin/challenges` | `challenge.manage` | List all challenges including drafts |
| POST | `/admin/challenges` | `challenge.manage` | Create a draft |
| GET | `/admin/challenges/{id}` | `challenge.manage` | Full admin detail (no flag value unless `challenge.flag`) |
| PATCH | `/admin/challenges/{id}` | `challenge.manage` | Edit challenge (audited) |
| POST | `/admin/challenges/{id}/publish` | `challenge.manage` | Publish (guard: flag present) |
| POST | `/admin/challenges/{id}/availability` | `challenge.manage` | Set availability flag/window |
| POST | `/admin/challenges/{id}/archive` | `challenge.manage` | Archive |
| POST | `/admin/challenges/{id}/attachments` | `challenge.file` | Upload attachment |
| PATCH | `/admin/challenges/{id}/attachments/{attachment_id}` | `challenge.file` | Replace attachment metadata/file |
| DELETE | `/admin/challenges/{id}/attachments/{attachment_id}` | `challenge.file` | Delete attachment (audited) |
| PUT | `/admin/challenges/{id}/flags` | `challenge.flag` | Set or rotate flag and matching rule |
| GET | `/admin/challenges/{id}/flags` | `challenge.flag` | Flag metadata only (never the value) |
| POST | `/admin/challenges/{id}/hints` | `hint.manage` | Add hint |
| PATCH | `/admin/challenges/{id}/hints/{hint_id}` | `hint.manage` | Edit hint |
| DELETE | `/admin/challenges/{id}/hints/{hint_id}` | `hint.manage` | Remove hint |

### GET `/challenges` — competitor list item

```json
{
  "slug": "web-01",
  "name": "Broken Login",
  "category": { "slug": "web", "name": "Web" },
  "difficulty": "EASY",
  "points": 300,
  "scoring_mode": "FIXED",
  "solve_count": 12,
  "first_blood": { "display_name": "solver_a", "achieved_at": "2026-12-15T10:02:11Z" },
  "solved": false,
  "available": true
}
```

### GET `/challenges` — guest list item

```json
{
  "slug": "web-01",
  "name": "Broken Login",
  "category": { "slug": "web", "name": "Web" },
  "difficulty": "EASY",
  "points": 300,
  "solve_count": 12,
  "first_blood": { "display_name": "solver_a", "achieved_at": "2026-12-15T10:02:11Z" },
  "available": true
}
```

The guest object has no `description`, `attachments`, `hints` or `solved` key. A guest request to `/challenges/{slug}` never returns those keys.

### Official categories and server-side challenge filters

The canonical challenge categories are `Crypto` (`crypto`), `Web` (`web`), `Pwn` (`pwn`), `Forensic` (`forensic`), `OSINT` (`osint`), `Reversing` (`reversing`), `Quantum` (`quantum`) and `Blockchain` (`blockchain`).

- `GET /competition/challenge-categories/` and `GET /admin/challenge-categories/` return `{ "results": [{ "order", "slug", "name", "description" }] }` for the official eight. The competitor endpoint also includes `challenge_count`, `solved_count`, `completion_percent` and `points_total` from released challenge records.
- Challenge payloads include `category` (exact display name) and `category_slug` (stable identifier). Admin challenge create/update accepts either an official slug or exact display name; invalid values return `400 VALIDATION_ERROR` with a `category` field error.
- `GET /competition/challenges/` accepts `category` (slug), `difficulty`, `status` (`SOLVED`/`UNSOLVED`), `search` (or `q`), `points` range, `sort` (`DEFAULT`, `POINTS_DESC`, `POINTS_ASC`, `DIFFICULTY`, `POPULARITY`, `SOLVES`, `TITLE`), `page` and `page_size` (maximum 100). Responses keep `available`, `message`, `total` and `challenges` and add `count`, `page`, `page_size`, `pages` and `summary` (`total`, `solved`, `unsolved`). Filters combine on the server and pagination preserves them.
- `GET /admin/challenges/` accepts `event`, `category` (slug), `state` and `search`/`q`; results are grouped by official category order in the admin UI.
- Guest event metadata (`GET /events/{slug}/challenges/`) returns only `id`, `title`, `category`, `category_slug` and `difficulty`.

### GET `/challenges/{slug}` — competitor detail

```json
{
  "slug": "web-01",
  "name": "Broken Login",
  "category": { "slug": "web", "name": "Web" },
  "difficulty": "EASY",
  "points": 300,
  "scoring_mode": "FIXED",
  "description": "Find the flaw in the login form at ...",
  "attachments": [
    { "id": 12, "filename": "source.zip", "size_bytes": 20480, "content_type": "application/zip" }
  ],
  "hints": [
    { "id": 3, "order": 1, "accessed": false, "cost_points": null }
  ],
  "solved": false,
  "solve_count": 12
}
```

**Rules**

- Guest: `403` or `404` on competitor-only sub-resources (attachments, hints, unlock). `GET /challenges/{slug}` returns the public shape, never the competitor shape.
- Unavailable or unpublished challenge to a competitor: `404 NOT_AVAILABLE`.
- Before the event is `ACTIVE` or `FROZEN`: competitor endpoints refuse with `409 COMPETITION_NOT_STARTED` or `404`.
- Attachment download checks role, registration approval, event state and availability; responds with `Content-Disposition: attachment` and `Cache-Control: no-store`; `403`/`404` otherwise.
- `POST /challenges/{slug}/hints/{id}/access`: body `{}`. `201` `{ id, order, text }` on success; `409 ALREADY_ACCESSED`; `409 HINT_LIMIT_REACHED` when the per-challenge hint access limit is reached; `404`; `403` for guests (D-06: hints are free, no points are deducted, no ledger entry is created). Hint access is authorised server-side.

### PUT `/admin/challenges/{id}/flags`

**Request**

```json
{
  "value": "KIUT{example_flag}",
  "is_primary": true,
  "case_sensitive": true,
  "trim_whitespace": true,
  "prefix_rule": "KIUT{"
}
```

**Rules:** the value is write-only. No response returns it. `200` returns metadata `{ challenge_id, has_flag: true, is_primary: true, case_sensitive, trim_whitespace, prefix_rule, rotated_at }`. Rotation is audited with the value replaced by `[REDACTED]`. Validation: non-empty, length cap; `prefix_rule` if present must match the start of the value.

### POST `/admin/challenges/{id}/publish`

**Responses:** `200` `{ id, publication_status: "PUBLISHED" }`; `422 PUBLISH_GUARD_FAILED` with `details.blocking` listing missing category, missing flag, invalid points. Guards are in [CHALLENGE_ENGINE.md](../modules/CHALLENGE_ENGINE.md) §10.

---

## 8. Submissions — `/api/v1/submissions/`

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/submissions` | Competitor | Submit a flag |
| GET | `/submissions/{id}` | Owner or `submission.monitor` | Single attempt record |
| GET | `/me/submissions` | Competitor | Own attempt history (see §3) |
| GET | `/admin/submissions` | `submission.monitor` | Monitoring with filters |

### POST `/submissions`

**Request — exactly these two fields**

```json
{ "challenge": "web-01", "flag": "KIUT{example_flag}" }
```

Any other field (`user_id`, `points`, `score`, `rank`, `solved`, `first_blood`, `submitted_at`, ...) returns `400 UNEXPECTED_FIELD`. No other body form is accepted.

**Outcomes**

| Case | Status | Body |
|---|---|---|
| Correct, new solve | `201` | `{ "code": "CORRECT", "points_awarded": 300, "new_total": 750, "first_blood": true, "solved_at": "..." }` |
| Correct, already solved | `200` | `{ "code": "ALREADY_SOLVED", "points_awarded": 0 }` |
| Incorrect | `200` | `{ "code": "INCORRECT" }` |
| Rate limited | `429` | `RATE_LIMITED` + `Retry-After`; `details.retry_after_seconds` |
| Not eligible (guest, unapproved, suspended) | `403` | `NOT_ELIGIBLE` |
| Competition closed or deadline passed | `409` | `COMPETITION_CLOSED` |
| Challenge unavailable | `404` | `NOT_AVAILABLE` |
| Malformed body / extra field | `400` | `INVALID_INPUT` / `UNEXPECTED_FIELD` |

**Security:** identity from session; server clock; rate limit per competitor per challenge and per competitor overall; attempt recorded for every outcome; response never includes the expected flag, its length, prefix or closeness.

---

## 9. Scoring — `/api/v1/scoring/`, `/api/v1/admin/scoring/`

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/scoring/challenges/{slug}` | Any | Current effective value and scoring mode |
| GET | `/admin/scoring/ledger` | `scoring.adjust` or `audit.read` | Ledger entries with filters |
| GET | `/admin/scoring/ledger/{user_id}` | `scoring.adjust` or `audit.read` | One competitor's ledger |
| POST | `/admin/scoring/adjustments` | `scoring.adjust` | Post a correction |
| GET | `/admin/scoring/configuration` | `scoring.configure` | Scoring rules for the event |
| PATCH | `/admin/scoring/configuration` | `scoring.configure` | Update scoring mode/parameters |
| GET | `/admin/scoring/first-blood` | `scoring.adjust` | First-blood records and timing |

### POST `/admin/scoring/adjustments`

**Request**

```json
{
  "competitor": 42,
  "challenge": "web-01",
  "entry_type": "REVERSAL",
  "points_delta": -300,
  "cause": "ADMIN_CORRECTION",
  "reason": "Challenge was broken; solves reversed per organiser decision",
  "previous_entry": 91
}
```

| Field | Validation |
|---|---|
| `competitor` | Existing user id with competition history |
| `challenge` | Optional challenge slug; required for `REVERSAL` of a challenge award |
| `entry_type` | `ADJUSTMENT`, `PENALTY`, `BONUS`, `REVERSAL` (never `SOLVE`) |
| `points_delta` | Non-zero integer; sign must be consistent with the entry type |
| `cause` | `ADMIN_CORRECTION` (system causes are not accepted from the client) |
| `reason` | Mandatory, non-empty, length cap 1000 |
| `previous_entry` | Optional ledger entry id; required for reversals of a specific award |

**Rules (D-10 accepted):** the acting administrator cannot be the competitor. The previous total is read from the ledger, never from the request. A second authorised approval is required for adjustments exceeding 10% of the current leader's score and for any adjustment after results are published; those requests return `202 PENDING_SECOND_APPROVAL` and need a second approver through the same endpoint with `approval_of`. The requester cannot approve their own request (`403 SELF_APPROVAL`). Otherwise `201` returns the new ledger entry and the new total. Every adjustment carries a mandatory reason and an audit record.

**Errors:** `400 VALIDATION_ERROR`, `403` without permission, self-adjust or self-approval, `404`, `409 APPROVAL_REQUIRED`, `422 INVALID_ADJUSTMENT`.

---

## 10. Leaderboard — `/api/v1/leaderboard/`

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/leaderboard` | Any (per visibility) | Current standings (paginated) |
| GET | `/leaderboard/activity` | Any (per visibility) | Recent solves and first blood |
| GET | `/leaderboard/challenges` | Any (per visibility) | Per-challenge solve progress |
| GET | `/leaderboard/final` | Any after publication | Published final results snapshot |
| POST | `/admin/leaderboard/recalculate` | `leaderboard.manage` | Rebuild projection from ledger |
| POST | `/admin/leaderboard/visibility` | `leaderboard.manage` | Hide or restore a competitor |
| POST | `/admin/results/publish` | `leaderboard.manage` | Run checks and publish final results |

### GET `/leaderboard`

**Response `200`**

```json
{
  "state": "ACTIVE",
  "frozen_at": null,
  "results": [
    {
      "rank": 1,
      "display_name": "solver_a",
      "university": "KIUT",
      "total_score": 1200,
      "solved_count": 5,
      "last_solve_at": "2026-12-15T11:20:00Z"
    }
  ],
  "count": 1,
  "next": null
}
```

- Ranking order is points, then number of solves, then earlier time at which the competitor reached the final total (D-04).
- `display_name` and `university` are included per D-13. No email, registration number, documents or other identifiers.
- Competitors who opted out of public listing are excluded from this endpoint and from the public activity feed; public ranks are consecutive over listed competitors only, with no gaps or placeholders (D-13). Their points and internal standing are unchanged.
- When scoreboard freeze is enabled (D-14, default OFF), the live leaderboard and live solve feed are hidden from competitors and guests with `{ "scoreboard_frozen": true, "hidden": true }`. Submissions and scoring continue; administrators keep the live internal view. Results appear when published.
- `order` is computed by the server. No `score`/`rank` query parameter is accepted.
- During event state `FROZEN`, standings are as of `frozen_at` and labelled by `frozen_at`. Event state `FROZEN` is not the same as scoreboard freeze.
- Before `ACTIVE` the response is `{ "state": "SCHEDULED", "results": [], "hidden": true }` or the configured placeholder.

### GET `/leaderboard/activity`

```json
{
  "results": [
    {
      "display_name": "solver_a",
      "challenge": { "slug": "web-01", "name": "Broken Login", "category": "Web" },
      "solved_at": "2026-12-15T10:02:11Z",
      "first_blood": true
    }
  ],
  "next": null
}
```

No description, hint or flag text ever appears here.

### POST `/admin/leaderboard/visibility`

```json
{ "competitor": 42, "action": "HIDE", "reason": "Under fair-play review" }
```

`action` ∈ `HIDE`, `RESTORE`. Response `200` with the exclusion record; audited; ledger untouched.

### POST `/admin/results/publish`

**Response:** `200` `{ "snapshot_version": 1, "published_at": "...", "event_state": "RESULTS_PUBLISHED" }`; `409 CONSISTENCY_CHECK_FAILED` with `details.checks`; `409 INVALID_STATE` unless the event is `CLOSED`.

---

## 11. Tickets and check-in — `/api/v1/tickets/`, `/api/v1/checkin/`

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/admin/tickets/{id}/revoke` | `ticket.manage` | Revoke with reason |
| POST | `/admin/tickets/{id}/reissue` | `ticket.manage` | Replace a ticket (D-11) |
| GET | `/admin/tickets` | `ticket.manage` or `checkin.perform` | Ticket list / status overview |
| POST | `/checkin/validate` | `checkin.perform` | Validate a reference and check in |
| GET | `/checkin/lookup` | `checkin.perform` | Manual lookup when scanning fails |
| GET | `/admin/checkin/stats` | `checkin.perform` | Attended versus expected counts |

### POST `/checkin/validate`

**Request**

```json
{ "reference": "tK9x...opaque..." }
```

Nothing else is accepted (`attendee_id`, `timestamp`, `operator_id` are rejected).

**Responses (all `200` for a completed validation, with a distinct `result`)**

```json
{
  "result": "VALID",
  "attendee": { "display_name": "A. Solver", "audience": "COMPETITOR", "university": "KIUT" },
  "checked_in_at": "2026-12-15T08:01:22Z",
  "operator": "Door 1"
}
```

| `result` | Meaning | HTTP |
|---|---|---|
| `VALID` | Checked in now; attendee admitted | 200 |
| `ALREADY_CHECKED_IN` | Includes `original_checked_in_at` and `original_operator` | 200 |
| `REVOKED` | Ticket revoked; no admission | 200 |
| `NOT_APPROVED` | Registration not approved | 200 |
| `NOT_FOUND` | Unknown reference | 200 |
| `CHECKIN_CLOSED` | Outside the check-in window | 200 |
| `INVALID_SIGNATURE` | Signed component failed (if HMAC used) | 200 |

- `401` unauthenticated; `403` without `checkin.perform`; `429` rate limited per operator.
- Every call is recorded in `check_ins` with outcome, operator and timestamp. Success is decided by the conditional update; a race loser gets `ALREADY_CHECKED_IN`.
- The response never includes email, phone, registration number or document data.

### GET `/checkin/lookup?reference=...` (or `?query=...`)

Manual lookup for when a QR cannot be scanned. `query` matches display name or student ID details; results are limited to minimal attendee info and the ticket reference/status. Rate limited and every lookup audited. This endpoint does **not** admit anyone; the operator must still validate the reference.

### POST `/admin/tickets/{id}/revoke` / `reissue`

- Revoke body: `{ "reason": "..." }` (mandatory). Response `200` with status `REVOKED`.
- Reissue (D-11 accepted): revoke the old ticket first, then create the replacement with `replacement_of_id` set to the old ticket, in one atomic transaction. Response `201` with the new ticket metadata. An old QR token is never reactivated.
- A checked-in ticket cannot use the normal reissue path: `409 ALREADY_CHECKED_IN`. A correction after check-in requires `admin.manage` (Super Administrator authorization), a mandatory reason, a second authorised administrator's approval, full audit history, and preservation of the original check-in record. The response never includes email, phone, registration number or document data.

---

## 12. Administration support — `/api/v1/admin/`

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/admin/overview` | Any active administrator | Event state, queue depth, capacity health, submission rate |
| GET | `/admin/permissions` | `admin.manage` | Staff accounts and permission grants |
| POST | `/admin/permissions` | `admin.manage` | Grant a permission |
| PATCH | `/admin/permissions/{id}` | `admin.manage` | Revoke a grant |
| GET | `/admin/audit` | `audit.read` | Filtered audit log |
| GET | `/admin/audit/export` | `audit.read` | Export filtered audit entries (CSV) |
| POST | `/admin/participants/{id}/suspend` | `participant.manage` | Suspend an account (sessions invalidated) |
| POST | `/admin/participants/{id}/reactivate` | `participant.manage` | Reinstate an account |

### GET `/admin/overview`

```json
{
  "event": { "id": 3, "state": "ACTIVE", "starts_at": "...", "ends_at": "..." },
  "registrations": { "pending_reviews": 4, "approved": 41, "released_today": 2 },
  "capacity": { "universities_at_limit": 1 },
  "submissions": { "per_minute": 18, "correct": 6, "incorrect": 11, "rate_limited": 1 },
  "alerts": []
}
```

No flags, documents, tokens or personal contact data.

### POST `/admin/permissions`

```json
{ "user": 17, "permission_code": "checkin.perform", "event_id": 3, "reason": "Door operator" }
```

`permission_code` must be one of the 20 canonical codes. A user cannot grant themselves a permission (`403 SELF_GRANT`). Response `201` with the grant record; audited.

---

## 13. Endpoint summary by audience

| Audience | Areas |
|---|---|
| Public | `GET /events/current`, `GET /announcements`, `GET /universities`, `GET /universities/capacity`, `POST /registrations`, `GET /leaderboard*` (per visibility), `GET /challenges/{slug}/stats`, auth login/recovery/verify |
| Authenticated (own) | `/me`, `/me/registrations`, `/me/ticket`, `/auth/logout`, password change |
| Competitor | `/challenges*` (competitor shape), `/submissions`, `/me/submissions`, `/me/solves`, `/me/score` |
| Guest | `/challenges*` (public shape), `/leaderboard*` (public shape), `/me/ticket` |
| Administrator | `/admin/*` with the specific permission code; role bundles per D-10; `audit.read` only for Super Administrator and Auditor |

---

## 14. Open API items

| Topic | Reference / status |
|---|---|
| Authentication transport (server-side session cookie) and CSRF | Resolved — D-02 accepted |
| Public display fields and opt-out on leaderboard | Resolved — D-13 accepted |
| Update transport for notifications/activity | Resolved — D-08 updated 2026-12-31: authenticated SSE `/api/v1/notifications/stream/` for private notifications and live challenge activity; HTTP notification endpoints remain for history, unread count, read actions, preferences and recovery |
| Scoreboard freeze behaviour | Resolved — D-14 accepted (default OFF; hides public leaderboard and live solve feed; submissions continue) |
| Two-person adjustment threshold and `202 PENDING_SECOND_APPROVAL` | Resolved — D-10 accepted (over 10% of current leader's score or after publication) |
| Registration without a university | Open owner decision D-16 |
| Idempotency key required or optional for submissions | Implementation detail; optional in the first version |
| Exact pagination style (cursor vs page number) | Implementation detail |

---

## Related documents

- [API architecture](../architecture/API_ARCHITECTURE.md)
- [API permissions](API_PERMISSIONS.md)
- [API error conventions](API_ERROR_CONVENTIONS.md)
- [Backend design](../architecture/BACKEND_DESIGN.md)
- [Roles and permissions](../product/USER_ROLES_AND_PERMISSIONS.md)
