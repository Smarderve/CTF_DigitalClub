# Frontend Design — KIUT Cyber CTF

Detailed design of the standalone React + TypeScript single-page application. It extends [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md) (principles, application areas, role-specific interfaces) with the concrete route tree, module structure, state and API-client design, authentication flow, live updates and test points.

**Status:** approved design reflecting decisions D-01 to D-15 (accepted 2026-12-15). Nothing is implemented. The frontend is **not a security boundary**; every rule is enforced by the backend.

---

## 1. Core decisions

| Topic | Design | Status |
|---|---|---|
| Build tool | Vite with the React + TypeScript template (proposed) | Proposed |
| Routing | Client-side router with route objects per feature area (proposed) | Proposed |
| Server state | A single data-fetching hook layer over the API client; no global store until a measured need exists | Proposed |
| Forms | Feature-owned form components with field-level validation that mirrors the API contract; server errors are authoritative | Proposed |
| Styling | Not prescribed. Functional requirements only; choose a consistent approach in the implementation phase. | Open |
| Live updates | One authenticated SSE subscription per session for notifications/live activity; HTTP for history/actions/recovery; D-08 updated 2026-12-31 (original polling design preserved in ADR-007) | D-08 updated |
| Auth transport | Django server-side session cookie (`HttpOnly`, `Secure`, `SameSite=Lax`) with CSRF token on state changes (D-02 accepted); no JWT or token in JavaScript storage | D-02 |

No visual mockups or design system are created here. This document defines behaviour, structure and data contracts.

---

## 2. Route tree

Routes are grouped by audience. Route guards are usability aids; the API is the enforcement.

```text
/                              Public landing (event summary, schedule, state, announcements)
/register                      Registration form (competitor or guest, capacity feedback)
/register/status               Application status and decision (token/link or logged-in)
/login                         Login
/recover                       Request password recovery
/recover/confirm               Set new password with token
/verify-email                  Email verification landing

/compete                       Competitor dashboard                  [guard: competitor]
/compete/challenges            Challenge catalogue                   [guard: competitor]
/compete/challenges/:slug      Challenge detail + submit form        [guard: competitor]
/compete/activity              Own submissions and solves            [guard: competitor]
/compete/profile               Own profile                           [guard: competitor]

/watch                         Spectator dashboard                   [guard: guest]
/watch/challenges              Public challenge metadata             [guard: guest]
/watch/challenges/:slug        Public challenge metadata detail      [guard: guest]

/leaderboard                   Standings (competitor, guest, public per config)
/activity                      Public solve feed (competitor, guest, public per config)
/announcements                 Announcements
/profile                       Account settings (any authenticated)
/ticket                        Own QR ticket                        [guard: approved attendee]

/admin                         Admin overview                        [guard: administrator]
/admin/registrations           Registration review queue
/admin/registrations/:id       Application detail, verification, decision
/admin/universities            Universities and allocations
/admin/challenges              Challenge management
/admin/challenges/:id          Challenge editor, files, flags, hints
/admin/events/:id              Event configuration and transitions
/admin/scoring                 Ledger, adjustments, first-blood monitor
/admin/leaderboard             Projection, visibility, results publication
/admin/announcements           Announcements
/admin/tickets                 Tickets and revocation
/admin/checkin                 Venue check-in (operator device)      [permission: checkin.perform]
/admin/audit                   Audit log                             [permission: audit.read]
/admin/permissions             Staff and permission grants           [permission: admin.manage]

*                              Not found / access denied
```

Rules:

1. The route guard reads the session response. If the user's role does not match the area, redirect to their home area (`/compete`, `/watch`, `/admin`, or `/` for anonymous) and show a short message.
2. A `403` from any API call renders the denied state inside the current page; it does not switch to another role's cached data.
3. An administrator route also carries a permission key where the backend requires one. Missing permission hides the link and the page explains the missing access; the backend still refuses.
4. The `/admin/checkin` route uses a dedicated minimal layout (large targets, no navigation chrome) so an operator on a phone cannot tap into another module by accident.

---

## 3. Folder structure

```text
frontend/src/
├── app/
│   ├── router.tsx            route tree, guards
│   ├── providers.tsx         auth provider, query provider, error boundary
│   ├── layouts/              PublicLayout, CompetitorLayout, GuestLayout, AdminLayout, CheckinLayout
│   └── App.tsx
├── api/
│   ├── client.ts             fetch wrapper: base URL, credentials, CSRF, error envelope parsing
│   ├── endpoints/            one module per API area (auth.ts, registrations.ts, challenges.ts, ...)
│   ├── errors.ts             ApiError, error code mapping
│   └── types.ts              request/response types shared with feature modules
├── auth/
│   ├── AuthProvider.tsx      session state (anonymous / user + event role + permissions summary)
│   ├── guards.tsx            RequireAuth, RequireRole, RequirePermission
│   └── csrf.ts               token bootstrap and header injection
├── features/
│   ├── public/               landing, announcements, schedule
│   ├── registration/         form, capacity feedback, status page
│   ├── auth/                 login, recover, verify email
│   ├── competitor/           dashboard, own activity, profile
│   ├── challenges/           catalogue, detail, attachments, hints, submit form
│   ├── leaderboard/          standings table, challenge matrix, solve feed
│   ├── spectator/            spectator dashboard, public challenge view
│   ├── ticket/               ticket card and QR display
│   ├── admin/                overview, events, registrations, universities, challenges, scoring, tickets, audit, permissions
│   └── checkin/              scan/validate screen, result states, manual lookup
├── components/               shared UI: DataState, Pagination, ConfirmDialog, ErrorMessage, Table, ...
├── hooks/                    useApiQuery, useMutation, usePolling, useDebounce, useDocumentTitle
├── lib/                      date/time, formatting, validation helpers, clipboard
├── styles/
└── types/
```

Rules:

- A feature owns its components, hooks, forms and API types. It may import `api/`, `components/`, `hooks/`, `lib/`, `auth/` and `types/`. It must not import from another feature's internals.
- `api/` is the only place that calls `fetch` or knows HTTP details.
- Shared components are domain-agnostic. A "ChallengeCard" belongs to `features/challenges`; a "DataState" wrapper belongs to `components/`.
- The competitor and spectator experiences share `leaderboard`, `ticket`, `profile`, `announcements` and `components`, but not challenge content components. The guest challenge view is its own component; it does not conditionally hide competitor fields.

---

## 4. API client

### 4.1 Responsibilities

| Responsibility | Detail |
|---|---|
| Base URL | Configured by environment; requests use `/api/v1/...` |
| Credentials | `credentials: "include"` — Django server-side session cookie (D-02 accepted) |
| CSRF | Read token from the CSRF cookie or a bootstrap endpoint; send `X-CSRFToken` on `POST`, `PATCH`, `PUT`, `DELETE` |
| JSON handling | `Content-Type: application/json`, except multipart uploads |
| Error parsing | Parse the server error envelope into `ApiError { status, code, message, details, requestId }` |
| Timeouts | Request timeout with an explicit error state |
| Abort | Support `AbortController` for navigation and polling cleanup |
| Forbidden fields | No endpoint module accepts or sends `user_id`, `points`, `score`, `rank`, `solved`, `first_blood` |

### 4.2 Error handling

```text
if response.ok → parse data
else → parse envelope; throw ApiError
  401 → clear session state, redirect to /login (once)
  403 → "You do not have access" state; do not retry
  404 → "Not found" / "Not available"
  409 → state conflict message from code (for example ALREADY_SOLVED, COMPETITION_CLOSED)
  429 → show Retry-After countdown on the affected action
  5xx → generic error with request id; retry only for safe GET
```

The UI switches on `code`, never on `message` text. See [API_ERROR_CONVENTIONS.md](../api/API_ERROR_CONVENTIONS.md).

### 4.3 Data hooks

- `useApiQuery(key, fetcher, options)` returns `{ data, loading, error, refetch }`.
- `useMutation(fn)` returns `{ mutate, loading, error, data }` and invalidates related queries on success.
- Mutations return the server result and update the local view with **server values** (for example, after a flag submission show the `points_awarded` and `new_total` returned by the server, never a locally added number).

---

## 5. Authentication state and session flow

```mermaid
sequenceDiagram
    participant App as React app
    participant Auth as AuthProvider
    participant API as Django API
    App->>Auth: boot
    Auth->>API: GET /api/v1/auth/session
    API-->>Auth: 200 { user, event_role, permissions_summary } or 401
    Auth->>App: session state
    App->>App: render route guard
    Note over App,API: On login the API sets the session cookie and returns the session payload
```

- The session payload contains only what the UI needs to render: user id, display name, email, account state, event id, event role, and the list of administrative permission codes the user holds for the event.
- The client never derives permissions from the role name. An admin button is shown only when the matching permission code is present in the payload, and the backend still checks.
- Logout calls `POST /api/v1/auth/logout`, then clears session state, aborts in-flight requests and clears cached query data.
- If a session expires, the first `401` triggers a redirect to login with `next` set to the current path.

---

## 6. Feature module design

### 6.1 Registration

- One form component per audience (`CompetitorRegistrationForm`, `GuestRegistrationForm`) that share field primitives from `components/`.
- On submit, the form sends the API payload; server field errors map back to fields.
- Capacity feedback: before submit, a debounced call to the public capacity endpoint shows whether seats exist for the chosen university and audience. This is guidance only; the submit response decides.
- Full competitor capacity: the response code `COMPETITOR_CAPACITY_FULL` carries a `guest_available` flag. The UI offers the guest path and carries over the entered data. `ALL_CAPACITY_FULL` shows the university, the full message and the KIUT Digital Club contact route.
- Fields (D-05 accepted): competitor form shows full name, email, password, university, student ID or registration number, consent. Guest form shows full name, email, password, university, consent. No college/faculty, department, year of study, programme or phone field. An identity-document upload appears only when the event specifically requires it.
- Status page shows the registration state, verification state, decision and reason, and the next step. It shows the review deadline (default 72 hours) and the reapply option when registration is still open (D-07).
- A person without a university has no defined path yet (open decision D-16); do not add an option that the API does not support.

### 6.2 Competitor challenge and submission

- Catalogue groups challenges by category, shows difficulty, server-provided points, solve count and own solve state.
- Detail page: description, attachments (download through the API, no direct links), free hints (accessed state, optional per-challenge limit, D-06), submit form.
- Attachment download: use an authenticated fetch to the attachment endpoint and save the returned blob. Do not put a direct file URL in an `href`.
- Submit form accepts only the flag string. On submit it shows one of the outcome states: correct (with points awarded and new total from the response), first blood, already solved, incorrect, competition closed, not eligible, rate limited (with `Retry-After`).
- After a correct solve the challenge list and own dashboard are refreshed from the server.

### 6.3 Spectator (guest) views

- Separate route group and components. The guest challenge list and detail show only name, category, difficulty, points where public, solve count, first blood and solve activity.
- The guest challenge component has no description, hint, attachment or submit element, and its API type has no such fields. If the API type changes, TypeScript fails the build rather than silently hiding a field.
- The spectator dashboard is a complete page: event state, live standings, solve feed, first-blood highlights, announcements and own ticket link.

### 6.4 Leaderboard and activity

- Standings table: rank, display name, university, score, solved count, first-blood indicator where relevant; responsive (cards on narrow screens). Ranking follows D-04 (points, solves, earlier time final total reached).
- Public ranks are consecutive over publicly listed competitors only, with no gaps or placeholders for opted-out competitors (D-13). Never render email, registration number, documents or other identifiers.
- Challenge matrix endpoint provides per-challenge solve markers with pagination.
- Activity feed shows recent solves and first blood; live challenge notifications arrive through the authenticated SSE stream (D-08 updated), with history available from HTTP.
- Account settings include the public leaderboard opt-out toggle (D-13) with a clear explanation: the competitor leaves the public leaderboard and live feed but keeps points and standing.
- Event-state `FROZEN` and published results are labelled clearly ("Scoreboard frozen at …", "Final results"). Scoreboard freeze (D-14) is separate: when enabled, live standings and live solve feed show a clear "scoreboard frozen" state for competitors and guests until results are published.

### 6.5 Ticket

- Shows the QR payload as a QR image/canvas generated on the client from the reference string, plus event name and attendee display name.
- Shows ticket status: valid, checked in (with time), revoked (with contact instruction).
- No personal data beyond what the API sends for the owner.
- The QR is not treated as an identity document by the UI; the check-in result screen on the operator device shows the resolved name.

### 6.6 Administration modules

Each of the 22 modules in [ADMINISTRATION.md](../modules/ADMINISTRATION.md) is a feature sub-area with the same shape:

- List view with filters and pagination.
- Detail view with the relevant workflow actions.
- Every destructive or fairness-affecting action opens a confirmation dialog that names the affected objects, requires a reason where the API requires one, and shows the server result.
- Forms are built from the same API types; server-side validation is the authority.
- Buttons are gated on the permission code from the session payload; the backend refuses regardless.

### 6.7 Check-in screen

- Minimal layout: one large input/scan control, a result panel readable at arm's length.
- States: valid (green + "ADMIT"), already checked in (amber + original time and operator), revoked, not approved, invalid, check-in closed, network error.
- Colour is never the only signal; every state has a word and an icon.
- Result clears after a short delay or on the next scan; no auto-submit without a scanned or typed reference.
- Manual lookup uses a separate control and is labelled as a manual admission.

---

## 7. Forms and validation

- Client validation mirrors format rules from the API contract: required fields, email format, password length, field length caps, file type and size before upload.
- Client validation never decides capacity, eligibility, points, score or state.
- Server `400` field errors are attached to the matching field; unknown field errors appear in a form-level message.
- File inputs check size and type on the client to fail fast, but the server performs the real content check.
- Double submission is prevented by disabling the submit control while a request is in flight and by using the backend's idempotency behaviour for registration and submission retries.

---

## 8. Loading, empty, error and denied states

Every server-backed component uses a `DataState` wrapper with explicit branches:

| State | Behaviour |
|---|---|
| Loading | Skeleton or spinner; layout is stable |
| Empty | Explains why it is empty and what to do next (for example "No challenges are available yet") |
| Error | Human message, request id for support, retry for safe GET |
| Denied | "You do not have access to this page/action"; distinct from not found |
| Competition states | "Not started", "Closed", "Scoreboard frozen", "Challenge unavailable" where relevant |

A list view must never render a blank page on error.

---

## 9. Responsive behaviour

- Breakpoints: phone (360 px and up), tablet, desktop (1440 px).
- Leaderboard tables become stacked cards on narrow screens; check-in and ticket pages are designed phone-first.
- Admin tables may scroll horizontally with a sticky first column, but primary actions stay reachable.
- Touch targets for check-in actions are at least 44 px.
- Forms are usable with a soft keyboard open; the submit button is not hidden behind it on the registration and login pages.

---

## 10. Live-update integration

The transport is D-08, updated 2026-12-31. Notification state is owned by one `NotificationProvider` mounted above the app:

- It loads notification history and preferences once at authentication, then opens one authenticated `EventSource` for `/api/v1/notifications/stream/`.
- Route changes do not reconnect; logout closes the stream; switching account closes and recreates it.
- Server events update the shared list, unread badge, popups and sounds. Events are deduplicated by notification id.
- On error it closes the native loop and reconnects with exponential backoff and jitter, passing the highest seen notification id so the server replays missed rows. Hidden tabs pause fallback checks; becoming visible reconnects if needed.
- If SSE is unavailable, controlled `/notifications/count/` checks with backoff trigger a history fetch only when the count differs. The provider never polls full history every 5 seconds.
- HTTP remains responsible for history pages, mark-read, mark-all-read and preference updates. Live data is display-only; a reload reproduces authoritative server state. See [Notifications and SSE](../modules/NOTIFICATIONS_AND_SSE.md).

---

## 11. Accessibility

- Every form control has a label; errors are announced with `aria-describedby` and live regions.
- Status changes (solve result, check-in result) use an ARIA live region.
- Colour is not the only carrier of meaning.
- The check-in result and leaderboard order remain understandable with large text and high contrast.

---

## 12. Frontend security rules

| Rule | Reason |
|---|---|
| Never store the session credential in JavaScript-readable storage when cookie auth is used | XSS cannot read an `HttpOnly` cookie |
| Never ship flags, answer patterns (beyond published format), scoring formulas or hidden challenge data | Secrets belong to the server |
| Never decide permissions, scores, ranks or eligibility on the client | Backend is authoritative |
| Do not place challenge files or identity documents in public paths or embed direct file URLs | Access control is per request |
| Render challenge descriptions with safe Markdown handling; no raw HTML injection | Untrusted content from authors/applicants |
| Clear cached data on logout and on role change | No cross-role data leakage on a shared device |
| Use the API error envelope; never display raw response bodies | No accidental disclosure of internal detail |

---

## 13. Frontend test points

| Area | Required tests |
|---|---|
| API client | Error envelope mapping, CSRF header injection, 401 handling |
| Route guards | Anonymous, guest, competitor, administrator routing |
| Registration | Field errors, full-capacity guest offer, all-full message |
| Challenges | Guest view renders no forbidden fields; attachment download uses API fetch; submit outcome states |
| Leaderboard | Renders server order; frozen/published labels |
| Ticket | Status rendering; QR contains only the reference string |
| Check-in | Result states including already-used and invalid |
| Admin | Permission-gated controls; confirmation dialogs require a reason |
| End-to-end | Registration → approval → login → solve → leaderboard → results; ticket → check-in |

Critical journey tests are listed in [TESTING_STRATEGY.md](../development/TESTING_STRATEGY.md).

---

## Related documents

- [Frontend architecture](FRONTEND_ARCHITECTURE.md)
- [API specification](../api/API_SPECIFICATION.md)
- [API error conventions](../api/API_ERROR_CONVENTIONS.md)
- [Roles and permissions](../product/USER_ROLES_AND_PERMISSIONS.md)
- [Security boundaries](../security/SECURITY_BOUNDARIES.md)
