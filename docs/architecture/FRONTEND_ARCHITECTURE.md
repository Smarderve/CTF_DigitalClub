# Frontend Architecture — KIUT Cyber CTF

The frontend is a standalone React application written in TypeScript. It renders the product and talks to the backend through the versioned API. **It is not a security boundary.**

Nothing here is implemented.

---

## 1. Principles

| # | Principle |
|---|---|
| F1 | The frontend never computes a score, a rank, a permission, a solved state or a flag verdict. It displays what the server returns. |
| F2 | Hiding a control is a usability decision. The backend enforces access. |
| F3 | The application is designed around **three distinct experiences** — competitor, guest, administrator — not one experience with removed parts. |
| F4 | Every server-backed view has explicit loading, empty, error and unauthorised states. |
| F5 | The API client is the only place that knows about HTTP, cookies, error envelopes and versioning. |
| F6 | Feature code is organised by domain, matching the backend areas where practical. |

## 2. Application areas

| Area | Route (proposed) | Audience | Main data |
|---|---|---|---|
| Public landing | `/` | Anonymous | Event summary, schedule, announcements |
| Registration | `/register` | Anonymous | Registration form, capacity feedback |
| Registration status | `/register/status` | Anonymous, pending applicant | Status, decision, reason |
| Login / recovery | `/login`, `/recover` | Anonymous | Credentials, recovery token |
| Competitor dashboard | `/compete` | Competitor | Own score, solves, recent activity, announcements |
| Challenge catalogue | `/compete/challenges` | Competitor | Categories, challenges, own solve state |
| Challenge detail | `/compete/challenges/:slug` | Competitor | Description, files, hints, submit form |
| Own submissions | `/compete/activity` | Competitor | Attempt history and outcomes |
| Leaderboard | `/leaderboard` | Competitor, guest, public | Rankings, solve counts |
| Solve feed | `/activity` | Competitor, guest | Recent solves, first blood |
| Spectator dashboard | `/watch` | Guest | Public metadata, live standings, announcements |
| Public challenge view | `/watch/challenges/:slug` | Guest | Name, category, difficulty, solves — **no description, no files** |
| Profile | `/profile` | Competitor, guest | Display name, account settings |
| Ticket | `/ticket` | Competitor, guest | QR code, event details, check-in state |
| Admin overview | `/admin` | Administrator | Event status, pending reviews, alerts |
| Admin registrations | `/admin/registrations` | Administrator | Queue, documents, decisions |
| Admin universities | `/admin/universities` | Administrator | Universities, allocations, occupancy |
| Admin challenges | `/admin/challenges` | Administrator | Challenge authoring, files, flags, hints |
| Admin scoring | `/admin/scoring` | Administrator | Ledger, corrections, first blood |
| Admin check-in | `/admin/checkin` | Venue operator | Ticket validation |
| Admin audit | `/admin/audit` | Auditor | Activity log |

## 3. Project structure (target)

```text
frontend/
├── src/
│   ├── app/                 # providers, router, app shell, error boundary
│   ├── api/                 # http client, endpoint modules, error mapping
│   ├── auth/                # auth state, guards, session refresh
│   ├── features/
│   │   ├── registration/
│   │   ├── competitor/
│   │   ├── challenges/
│   │   ├── submissions/
│   │   ├── leaderboard/
│   │   ├── spectator/
│   │   ├── ticket/
│   │   └── admin/
│   ├── components/          # shared, domain-agnostic components
│   ├── hooks/
│   ├── lib/                 # formatting, time, validation helpers
│   ├── styles/
│   └── types/               # shared API types
└── tests/
```

Rules:

- `features/<name>` contains its own components, hooks, API calls and types. A feature may import from `components`, `lib` and `api`, not from another feature's internals.
- `api/` is the only place that calls `fetch` or an HTTP library.
- No global state container is chosen yet. Prefer server state plus local state until a concrete need for a shared store appears.

## 4. Backend communication

```mermaid
sequenceDiagram
    participant UI as React component
    participant Q as Data hook
    participant C as API client
    participant S as Django API
    participant CS as Cache / store
    UI->>Q: request data
    Q->>C: getChallenge(slug)
    C->>S: GET /api/v1/challenges/slug (cookies)
    S-->>C: 200 role-filtered payload
    C->>C: normalise, map errors
    C-->>Q: typed result
    Q->>CS: store server state
    Q-->>UI: data, loading, error
```

Rules:

- All requests are relative to a configured API base and carry the `/api/v1/` prefix.
- Credentials are attached automatically if cookie authentication is chosen; the CSRF token is read from the cookie or a bootstrap endpoint and sent on state-changing requests.
- Errors are mapped from the server's error envelope to a typed shape. Components never read raw HTTP status codes.
- The client never sends `user_id`, `points`, `score`, `rank`, `solved` or `first_blood`. If a component seems to need them, the API contract is wrong.

## 5. Authentication state and route protection

```mermaid
flowchart TD
    A[App boot] --> B[GET /api/v1/auth/session]
    B -->|200| C[Store user + event role]
    B -->|401| D[Anonymous]
    C --> E{Event role}
    E -->|Competitor| F[/compete/*]
    E -->|Guest| G[/watch/*]
    E -->|Administrator| H[/admin/*]
    D --> I[/login, /register, public pages]
    F -.->|API returns 403| J[Access denied view]
```

- A route guard redirects unauthenticated users to login and keeps the intended destination.
- A role guard decides which area a user lands in, but the API is what actually refuses requests.
- A `403` from any request shows a clear denied state; it never falls back to cached data from another role.
- After logout, clear cached server state and in-flight requests.
- A `401` clears cached server state and redirects to login with `next` set to the current path.

## 6. Role-specific interfaces

### Competitor UI

- Dashboard with own score, rank, solved count, recent solves, announcements.
- Catalogue showing categories, challenge cards with difficulty, points (server value), solve count and own solve marker.
- Challenge detail with description, attachments, free hint access controls (within the per-challenge limit, D-06), and the submit form.
- Submission feedback that distinguishes: correct, already solved, incorrect, competition closed, not eligible, rate limited.
- Personal activity and score breakdown that matches the server ledger view.

### Guest UI

The guest experience must be deliberately complete as a spectator product:

- Live leaderboard and solve feed, unless scoreboard freeze is enabled for the event (D-14): then a clear "scoreboard frozen" state replaces them until results are published.
- Challenge grid with public metadata and solve statistics.
- First-blood highlights.
- Announcements.
- Ticket view.

It must **not** request or render description text, hint text, attachment links or submission controls. The API for guests returns none of these, so the UI must not be built to expect them.

### Administrator UI

- Overview: event state, registration queue depth, submission rate, anomalies.
- Registration review: documents, applicant data, decision with reason.
- Universities and allocations: occupancy versus quota, edit with validation.
- Challenges: authoring, file upload, flag configuration, publish/availability controls.
- Scoring: ledger drill-down, correction form with mandatory reason; requests over 10% of the current leader's score or after results publication show the second-approval step (D-10).
- Event controls: scoreboard freeze on/off (D-14, default OFF) with confirmation and reason.
- Check-in: large-target, fast ticket validation suited to a phone at the venue.
- Audit: filtered, read-only log.

## 7. UI states

Every data view implements four states explicitly:

| State | Requirement |
|---|---|
| Loading | Skeleton or spinner; no layout jump |
| Empty | Explains why it is empty and what to do next |
| Error | Human-readable message, retry where safe, no stack traces |
| Denied | Clear "you do not have access" state, distinct from "not found" |

Additional states for competition UI: "not started", "closed", "scoreboard frozen", "challenge unavailable".

## 8. Live updates

D-08 was updated on 2026-12-31. Notification delivery now uses one authenticated SSE subscription per session inside `NotificationProvider`; HTTP remains for history, read state, preferences and controlled fallback. Design the UI so the transport stays isolated:

- The notification provider owns SSE connection lifecycle, deduplication, reconnect backoff and count-based fallback; components share its state.
- Do not poll `/api/v1/notifications/` repeatedly to detect new notifications; reconnect uses the last notification id and replays missed rows.
- WebSockets are not required; SSE matches one-way notification delivery.
- Live data is advisory for display. A page reload always produces the same authoritative result from the server. See [Notifications and SSE](../modules/NOTIFICATIONS_AND_SSE.md).

## 9. Responsiveness and accessibility

- Layouts work on a 360 px phone and a 1440 px laptop.
- Tables become cards or scroll containers on small screens; the leaderboard must remain readable.
- The check-in screen is designed for a phone in one hand at a busy venue.
- Form errors are associated with their fields and announced to assistive technology.
- Colour is never the only signal for solve state, first blood or ticket status.

## 10. What the frontend must never contain

| Forbidden | Why |
|---|---|
| Flags, expected answers, answer prefixes beyond what is published | Secrets belong to the server |
| A scoring formula implementation | Scoring is server-side (D-03 accepted; authoritative formula in ADR-006) |
| A client-side "is admin" decision used as protection | Authorisation is server-side |
| A capacity or quota calculation used for admission decisions | Quotas are reserved on the server |
| Stored personal data of other users | Privacy |
| Session identifiers or authentication secrets in JavaScript-readable storage | D-02 accepted: server-side sessions in an `HttpOnly` cookie |
| Rendering an opted-out competitor on the public leaderboard or live feed | D-13 accepted |

## Related documents

- [System architecture](SYSTEM_ARCHITECTURE.md)
- [Frontend design](FRONTEND_DESIGN.md) — route tree, folder structure, API client, feature modules
- [API architecture](API_ARCHITECTURE.md) · [API specification](../api/API_SPECIFICATION.md) · [API error conventions](../api/API_ERROR_CONVENTIONS.md)
- [Backend architecture](BACKEND_ARCHITECTURE.md)
- [Roles and permissions](../product/USER_ROLES_AND_PERMISSIONS.md)
- [Access control](../security/ACCESS_CONTROL.md)
