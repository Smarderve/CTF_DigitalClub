# System Architecture — KIUT Cyber CTF

**Status:** architecture baseline reflecting decisions D-01 to D-15 (accepted 2026-12-15), with D-08 updated 2026-12-31: one custom Django CTF engine (D-01), server-side sessions (D-02), authenticated SSE for notifications/live activity plus HTTP history/actions/recovery and ASGI deployment (D-08), static challenges only in the first release (D-09). Implementation details are documented in the module guides; see [Notifications and SSE](../modules/NOTIFICATIONS_AND_SSE.md).

---

## 1. Architectural style

| Aspect | Decision | Status |
|---|---|---|
| Backend style | Modular monolith: one Django project, many focused applications | Confirmed |
| Frontend style | Standalone single-page application, independent of Django templates | Confirmed |
| Client-server contract | Versioned JSON API under `/api/v1/` | Confirmed |
| Primary datastore | PostgreSQL | Confirmed |
| Cache | Redis, only when a documented need exists | Proposed |
| Background jobs | Celery, only when a documented need exists | Proposed |

Microservices are explicitly out of scope. A single deployable backend with clear internal boundaries is easier to reason about for a small team and keeps transactions simple, which matters most for flag validation and scoring.

## 2. Component diagram

```mermaid
flowchart TB
    subgraph Clients
        CB[Competitor browser]
        GB[Guest browser]
        AB[Administrator browser / operator device]
    end

    subgraph Frontend["React SPA (TypeScript)"]
        PUB[Public pages]
        REGUI[Registration]
        COMP[Dashboard]
        GUEST[Spectator dashboard]
        ADMINUI[Admin dashboard]
        APICLIENT[API client + auth state]
    end

    subgraph Backend["Django project (modular monolith)"]
        MW[Middleware:<br/>security, session, CSRF, CORS, rate limit]
        API[Django REST Framework<br/>/api/v1/]
        SVC[Domain services]
        MODS[Applications:<br/>accounts, events, universities,<br/>registrations, challenges,<br/>submissions, scoring,<br/>leaderboard, administration, audit]
        ADMIN[Framework admin<br/>limited to trusted staff]
    end

    subgraph Data
        PG[(PostgreSQL)]
        FILES[(Private file storage)]
        PUBLIC[(Public static/media)]
    end

    subgraph Optional["Optional, not yet required"]
        REDIS[(Redis)]
        CELERY[Celery worker]
    end

    CB --> PUB
    CB --> COMP
    GB --> GUEST
    AB --> ADMINUI
    PUB --> APICLIENT
    REGUI --> APICLIENT
    COMP --> APICLIENT
    GUEST --> APICLIENT
    ADMINUI --> APICLIENT
    APICLIENT -->|HTTPS JSON| MW
    MW --> API
    API --> SVC
    SVC --> MODS
    MODS --> PG
    SVC --> FILES
    API --> PUBLIC
    ADMIN --> MODS
    MODS -.optional.-> REDIS
    SVC -.optional.-> CELERY
    CELERY -.optional.-> PG
```

## 3. Trust boundaries

| Boundary | Inside | Outside | Rule |
|---|---|---|---|
| B1 — Browser to API | Django backend | Every browser | Everything from the client is untrusted. Identity comes from the session, never from the payload. |
| B2 — API to database | Application | PostgreSQL | The application owns all writes. Direct client access to the database is impossible by design. |
| B3 — Public files vs private files | Permission-checked delivery | Public static assets | Challenge attachments and identity documents are **never** in the public serve path. |
| B4 — Platform to live challenge environments | Core platform | Vulnerable targets | Live challenges are excluded from the first release (D-09). Any future live target must not reach the database, the session store or the private file store, and must use separate hosts, no shared credentials, network restrictions and a separate security review. |
| B5 — Administrator UI to backend | Backend | Admin browser | Administrative endpoints check permissions on the server; the UI only hides controls. |

## 4. Request path

```mermaid
sequenceDiagram
    participant B as Browser
    participant P as Reverse proxy (TLS, request limits)
    participant M as Django middleware
    participant A as DRF view
    participant S as Service layer
    participant D as PostgreSQL
    B->>P: HTTPS request
    P->>M: forwarded request
    M->>M: security headers, session, CSRF, CORS, throttle
    M->>A: authenticated request
    A->>A: function-level permission, input validation
    A->>S: command or query
    S->>S: object-level authorisation, state guards
    S->>D: transactional read/write
    D-->>S: result
    S-->>A: domain result
    A-->>B: role-filtered JSON
```

The reverse proxy is part of any real deployment, but this documentation does not choose a hosting or deployment architecture. The proxy is mentioned only because request-size limits and coarse rate limiting belong there, and DRF throttling alone is not a defence against brute force or resource exhaustion.

## 5. Responsibility split

| Concern | Owner | Notes |
|---|---|---|
| Identity, session, password policy | Backend `accounts` | Never mirrored as authority in the frontend |
| Which role the user has for this event | Backend | Sent to the client for rendering only |
| Registration capacity and reservation | Backend `registrations` + `universities` | Atomic, inside a transaction |
| Whether a challenge is visible | Backend `challenges` + `events` | Two independent gates |
| Whether a flag is correct | Backend `submissions` | Flag never leaves the server |
| Points, rank, first blood | Backend `scoring`, `leaderboard` | Derived from ledger, never from client |
| Formatting, navigation, optimistic UI | Frontend | Display only, always reconciled with server response |
| Long-running work (email bursts, exports) | Celery, when needed | Not required for the first release |

## 6. Optional infrastructure — intended purposes

Documented so that nobody adds them by reflex. Each requires a concrete reason.

### Redis

| Candidate use | Why Redis | Is it needed now? |
|---|---|---|
| Session store | Fast session reads, easy expiry | No. The database session backend is adequate for a single event. |
| Rate-limit counters shared across processes | Consistent limits across workers | Possibly, if the event runs multiple application processes |
| Cached leaderboard payload | Avoid recomputation on every poll | Possibly, during `ACTIVE` with high spectator traffic |
| Cached challenge catalogue | Cheap repeated reads | Possibly |

Constraints if adopted: Redis must never hold the only copy of competition data. If Redis is lost, scores, solves and tickets must be fully recoverable from PostgreSQL. Session loss is acceptable; competition data loss is not.

### Celery

| Candidate use | Why a worker | Is it needed now? |
|---|---|---|
| Bulk email (approval notifications, reminders) | Do not block a request on SMTP | Only when email volume or latency makes it necessary |
| Result exports (CSV) | Long request avoided | Possibly at results time |
| Leaderboard snapshots | Scheduled recomputation | Only if recomputation becomes expensive |
| Live challenge provisioning | Provisioning takes time | Not in the first release (D-09: static only); future work |

Constraints if adopted: worker tasks must be idempotent, and any task that changes competition data must use the same service functions and transactions as the API. A background task must never bypass authorisation rules — it acts as the system, and must record its own audit entries.

## 7. Cross-cutting concerns

| Concern | Approach | Document |
|---|---|---|
| Authentication | Django server-side session cookie with CSRF (D-02); MFA mandatory for all administrators; Argon2id | [AUTHENTICATION.md](../modules/AUTHENTICATION.md), [AUTHENTICATION_DESIGN.md](../security/AUTHENTICATION_DESIGN.md) |
| Authorisation | Function-level + object-level, on every protected endpoint | [ACCESS_CONTROL.md](../security/ACCESS_CONTROL.md) |
| Competition state | Central state machine consulted by services | [COMPETITION_LIFECYCLE.md](../product/COMPETITION_LIFECYCLE.md) |
| Time | UTC in the database; server time is authoritative for deadlines | [COMPETITION_LIFECYCLE.md](../product/COMPETITION_LIFECYCLE.md) |
| Audit | Append-only log written by services, never by the client | [ADMINISTRATION.md](../modules/ADMINISTRATION.md) |
| Consistency under load | Database transactions with row locks where counters collide | [DATABASE_DESIGN.md](DATABASE_DESIGN.md) |
| Errors | Uniform error envelope, no internal detail | [API_ARCHITECTURE.md](API_ARCHITECTURE.md) |
| Live updates | Authenticated SSE per session for notifications/live activity; HTTP history/actions/recovery; after-commit dispatch, heartbeats, Last-Event-ID replay and controlled count fallback; ASGI single-worker deployment; WebSockets not required | [Notifications and SSE](../modules/NOTIFICATIONS_AND_SSE.md), [FRONTEND_DESIGN.md](FRONTEND_DESIGN.md) |

## 8. Why these boundaries

| Choice | Reasoning |
|---|---|
| Modular monolith, not services | One team, one event, strong need for transactions. Splitting the write path would make "flag valid + solve recorded + points awarded + first blood assigned" much harder to keep atomic. |
| Separate SPA, not Django templates | Confirmed by the technology direction; gives a cleaner division between presentation and competition logic. |
| PostgreSQL | Confirmed. Row-level locking, unique constraints, transactional integrity and `SELECT ... FOR UPDATE` are exactly what quota and first-blood correctness need. |
| Flag validation in the backend service layer, not in serializers | Serializers validate shape; services own competition rules. Keeping the rule out of serializers prevents a second copy of the rule appearing in a second endpoint. |

## 9. Explicit non-goals for this architecture

- No microservices, message bus, or event-sourced core in the first release.
- No GraphQL layer.
- No multi-tenant hosting of unrelated competitions.
- No hosting, container or deployment topology decision. That decision is deferred and is not part of the current requirements.
- No integration with the Digital Club website.

## Related documents

- [Frontend architecture](FRONTEND_ARCHITECTURE.md) · [Frontend design](FRONTEND_DESIGN.md)
- [Backend architecture](BACKEND_ARCHITECTURE.md) · [Backend design](BACKEND_DESIGN.md) · [Module dependencies](MODULE_DEPENDENCIES.md)
- [API architecture](API_ARCHITECTURE.md) · [API specification](../api/API_SPECIFICATION.md)
- [Database design](DATABASE_DESIGN.md) · [Database architecture](../database/DATABASE_ARCHITECTURE.md)
- [Data flow](DATA_FLOW.md) · [Integration architecture](INTEGRATION_ARCHITECTURE.md)
- [Security architecture](../security/SECURITY_ARCHITECTURE.md) · [Security boundaries](../security/SECURITY_BOUNDARIES.md)
- [ADR-001 Backend architecture](../decisions/ADR-001-BACKEND-ARCHITECTURE.md)
