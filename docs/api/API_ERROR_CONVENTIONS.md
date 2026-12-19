# API Error Conventions — KIUT Cyber CTF

The error contract shared by the backend and the frontend. Every endpoint follows it. The frontend switches on the stable `code`, never on the human `message`.

**Status:** approved baseline reflecting decisions D-01 to D-15 (accepted 2026-12-15). No endpoint is implemented.

---

## 1. Error envelope

All error responses have one JSON shape:

```json
{
  "error": {
    "code": "CAPACITY_EXHAUSTED",
    "message": "Competitor seats for this university are full.",
    "details": { "university": 7, "audience": "competitor", "guest_available": true },
    "request_id": "req_01HZX9..."
  }
}
```

| Field | Rule |
|---|---|
| `code` | Stable, upper snake case, machine-readable. The frontend switches on it |
| `message` | Short, safe to show to the user, no internal detail |
| `details` | Optional object: field errors (`details.fields`), state context, retry seconds, blocking guard list. Never secrets, stack traces, SQL, internal paths, other users' data, or whether a flag is close |
| `request_id` | Correlation id also written to server logs; shown to the user for support |

`details` must never contain a flag value, expected answer, password, token, session id, document content, or data belonging to another user.

---

## 2. Status codes

| Status | Use | Envelope code examples |
|---|---|---|
| `200` | Success, including a business-negative outcome that is not an error (for example `INCORRECT`, `ALREADY_CHECKED_IN`) | — |
| `201` | Resource created | — |
| `202` | Accepted for later processing (password reset request; sensitive score adjustment awaiting a second approval) | — |
| `204` | Success, no body | — |
| `400` | Malformed or invalid input | `VALIDATION_ERROR`, `INVALID_INPUT`, `UNEXPECTED_FIELD` |
| `401` | Not authenticated, session expired, wrong login credentials | `NOT_AUTHENTICATED`, `INVALID_CREDENTIALS`, `SESSION_EXPIRED` |
| `403` | Authenticated but not permitted (role, permission, ineligible, self-action) | `FORBIDDEN`, `NOT_ELIGIBLE`, `NOT_VERIFIED`, `SELF_ACTION` |
| `404` | Not found, or existence hidden from this role | `NOT_FOUND`, `NOT_AVAILABLE` |
| `409` | Conflict with the current state | `COMPETITION_CLOSED`, `ALREADY_SOLVED`, `ALREADY_DECIDED`, `ALREADY_CHECKED_IN`, `INVALID_TRANSITION`, `DUPLICATE_REGISTRATION`, `EMAIL_ACCOUNT_EXISTS`, `CAPACITY_EXHAUSTED`, `ALLOCATION_BELOW_RESERVED`, `RESULTS_PUBLISHED` |
| `413` | Request body or upload too large | `PAYLOAD_TOO_LARGE` |
| `415` | Unsupported content type | `UNSUPPORTED_MEDIA_TYPE` |
| `422` | Well-formed request fails a domain rule guard | `PUBLISH_GUARD_FAILED`, `TRANSITION_GUARD_FAILED`, `INVALID_ADJUSTMENT`, `CONSISTENCY_CHECK_FAILED` |
| `429` | Rate limited | `RATE_LIMITED` |
| `500` | Unexpected server error; generic message only | `INTERNAL_ERROR` |
| `503` | Dependent service unavailable (database, storage) | `SERVICE_UNAVAILABLE` |

**403 versus 404:** use `404` where revealing an object's existence is itself sensitive: another user's registration, an unavailable or unpublished challenge, a document the actor may not know exists. Use `403` for a clear role refusal on an endpoint that has no hidden object (guest calling a competitor-only endpoint, user without a permission).

---

## 3. Code catalogue

### 3.1 Authentication

| Code | HTTP | Meaning | Frontend behaviour |
|---|---|---|---|
| `INVALID_CREDENTIALS` | 401 | Wrong email or password (identical for unknown email) | Show generic login error |
| `ACCOUNT_NOT_VERIFIED` | 403 | Email not verified | Show verify-email guidance |
| `ACCOUNT_INACTIVE` | 403 | Suspended or deactivated | Generic refusal |
| `NOT_AUTHENTICATED` | 401 | No session | Redirect to login |
| `SESSION_EXPIRED` | 401 | Session expired | Redirect to login with `next` |
| `MFA_REQUIRED` | 200/403 in flow | Second factor needed | Show MFA form |
| `INVALID_TOKEN` | 400 | Reset/verification token invalid, used or expired | Ask for a new link |
| `RATE_LIMITED` | 429 | Too many attempts | Show `Retry-After` |
| `WEAK_PASSWORD` | 400 | Password fails policy | Show requirements |

### 3.2 Authorization

| Code | HTTP | Meaning |
|---|---|---|
| `FORBIDDEN` | 403 | Missing role or permission |
| `NOT_ELIGIBLE` | 403 | Authenticated but not an approved competitor/attendee for this action |
| `SELF_ACTION` | 403 | Action on own registration/score/permission is forbidden |
| `SELF_GRANT` | 403 | User attempted to grant themselves a permission |
| `NOT_VERIFIED` | 403 | Email verification required before this action |

### 3.3 Registration and allocation

| Code | HTTP | Meaning | `details` |
|---|---|---|---|
| `VALIDATION_ERROR` | 400 | Field validation failed | `fields: { field: [messages] }` |
| `COMPETITOR_CAPACITY_FULL` | 409 | Competitor seats full | `university`, `guest_available` |
| `ALL_CAPACITY_FULL` | 409 | Competitor and guest seats full | `university`, `contact_route` |
| `DUPLICATE_REGISTRATION` | 409 | Email already registered for this event | — |
| `EMAIL_ACCOUNT_EXISTS` | 409 | Email already belongs to an account; log in and register from the session | — |
| `DUPLICATE_REGISTRATION_NUMBER` | 409 | Registration number already used at this university | — |
| `REGISTRATION_NOT_OPEN` | 409 | Event not accepting registrations | `event_state` |
| `REGISTRATION_NOT_CANCELLABLE` | 409 | Cannot cancel in current state | `current_status` |
| `ALLOCATION_BELOW_RESERVED` | 409 | Limit below current reserved count | `limit`, `reserved` |
| `ALREADY_DECIDED` | 409 | Registration already decided | `current_status` |
| `NOT_IN_REVIEW` | 409 | Registration is not awaiting review | `current_status` |
| `UNIVERSITY_NOT_AVAILABLE` | 400 | University not configured/active for the event | — |

### 3.4 Competition, challenges and submissions

| Code | HTTP | Meaning |
|---|---|---|
| `COMPETITION_NOT_STARTED` | 409 | Event not yet `ACTIVE` |
| `COMPETITION_CLOSED` | 409 | Event not accepting submissions or past deadline |
| `CHALLENGE_NOT_AVAILABLE` / `NOT_AVAILABLE` | 404 | Challenge unpublished, unavailable or outside window |
| `NOT_FOUND` | 404 | Resource does not exist or is hidden |
| `ALREADY_SOLVED` | 200/409 | Competitor already solved (used as a business outcome) |
| `ALREADY_ACCESSED` | 409 | Hint already accessed |
| `HINT_LIMIT_REACHED` | 409 | Per-challenge hint access limit reached (D-06; hints are free, no points deducted) |
| `APPROVAL_REQUIRED` | 409 | Sensitive score adjustment needs a second authorised approval (D-10) |
| `INVALID_INPUT` | 400 | Body shape invalid |
| `UNEXPECTED_FIELD` | 400 | Unknown or forbidden field present (with `details.fields` listing field names only) |
| `PUBLISH_GUARD_FAILED` | 422 | Challenge cannot be published | `details.blocking` |
| `INVALID_TRANSITION` | 409 | Event/challenge state transition not allowed | `details.current_state`, `allowed` |
| `TRANSITION_GUARD_FAILED` | 422 | Transition guards not met | `details.blocking` |
| `INVALID_ADJUSTMENT` | 422 | Score adjustment fails a rule (sign mismatch, etc.) | — |
| `CONSISTENCY_CHECK_FAILED` | 409 | Results publication blocked | `details.checks` |
| `RESULTS_PUBLISHED` | 409 | Action needs reopening the event first | — |

### 3.5 Tickets and check-in

| Code | HTTP | Meaning |
|---|---|---|
| `TICKET_NOT_VALID` | 200 result | Check-in state (see the `result` field in the check-in response: `VALID`, `ALREADY_CHECKED_IN`, `REVOKED`, `NOT_APPROVED`, `NOT_FOUND`, `CHECKIN_CLOSED`) |
| `ALREADY_CHECKED_IN` | 409 / 200 | Duplicate check-in attempt |
| `TICKET_REVOKED` | 409 | Operation on a revoked ticket |
| `REISSUE_NOT_ALLOWED` | 409 | Reissue refused by the D-11 revoke-first policy (for example a checked-in ticket on the normal path) |

Check-in validation returns a structured **result**, not an error envelope, for completed validations (valid, already used, revoked, not found, not approved, closed). Transport failures (unauthenticated, no permission, rate limited) use the normal error envelope.

---

## 4. Validation error details

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Some fields are invalid.",
    "details": {
      "fields": {
        "registration_number": ["This field is required."],
        "email": ["Enter a valid email address."],
        "consent": ["Consent is required to process your application."]
      }
    },
    "request_id": "req_..."
  }
}
```

- Keys of `details.fields` match request field names.
- Field messages are safe to display.
- For unknown/forbidden fields, `details.fields` lists only the field names, not values.

---

## 5. Rate-limit responses

`429` with header `Retry-After: <seconds>` and body:

```json
{
  "error": {
    "code": "RATE_LIMITED",
    "message": "Too many requests. Try again shortly.",
    "details": { "retry_after_seconds": 30 },
    "request_id": "req_..."
  }
}
```

- The frontend disables the affected action for the retry period and shows the wait time.
- A flag submission that is rate limited must be visually distinct from an incorrect flag.
- Repeated rate-limit hits on authentication or submission are written to the audit log at an alarm threshold.

---

## 6. Server errors and request ids

- Every response carries a `request_id` (header `X-Request-ID` and, for errors, the envelope). It is generated at the edge or accepted from a trusted proxy header.
- `500` and `503` responses contain no stack trace, SQL, file path, framework name or internal host name. Debug pages are never enabled in a shared environment.
- Logs contain the `request_id`, the route, status, duration and actor id when authenticated; never passwords, tokens, flags or document content.
- Support can find the request by `request_id` in logs.

---

## 7. Idempotency and retries

| Operation | Retry rule |
|---|---|
| `POST /registrations` | `Idempotency-Key` header; a repeated key with the same body returns the original `201`/`409` outcome without creating a second registration |
| `POST /submissions` | `Idempotency-Key` optional; a repeated key returns the original outcome. Even without a key, the unique solve constraint prevents double points |
| `POST /auth/password/reset` | Always `202`; repeated requests are rate limited |
| `POST /checkin/validate` | Repeated calls return `ALREADY_CHECKED_IN`; never a second success |
| `POST /admin/scoring/adjustments` | Not idempotent; a duplicate submission creates a second correction. The frontend must disable double submit and show the resulting entry for confirmation |
| `POST /admin/registrations/{id}/decision` | A second decision returns `409 ALREADY_DECIDED` (or `202`/`409` per override rules) |
| Safe `GET` requests | May be retried with backoff |

A 4xx response is never retried automatically except for `429` (after `Retry-After`) on user-initiated actions.

---

## 8. API versioning and deprecation

- All endpoints live under `/api/v1/`. Additive changes (new optional response field, new endpoint) stay in `v1`.
- Removing or renaming a field or changing a type requires `/api/v2/`.
- A deprecated endpoint or field is marked in the documentation and kept working for the current event, then removed.
- Unknown JSON fields in requests are rejected under the strict allow-list rule (`UNEXPECTED_FIELD`) rather than ignored.

---

## 9. Error-handling contract for the frontend

| Case | Required behaviour |
|---|---|
| `400` with `details.fields` | Map to form fields; show a summary message |
| `401` | Clear session state, redirect to login once |
| `403` | Show a denied state; do not retry or fall back to cached data |
| `404` | Show "not found/unavailable"; do not leak that another role would see it |
| `409` | Show a message derived from `code`; refresh the view state |
| `429` | Show wait time; disable action until then |
| `5xx` | Show generic error with `request_id`; retry only safe GET |
| Unknown `code` | Show the generic `message`; log the `request_id` |

---

## Related documents

- [API specification](API_SPECIFICATION.md)
- [API permissions](API_PERMISSIONS.md)
- [API architecture](../architecture/API_ARCHITECTURE.md)
- [Frontend design](../architecture/FRONTEND_DESIGN.md)
- [Security architecture](../security/SECURITY_ARCHITECTURE.md)
