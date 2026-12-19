# Integration Architecture — KIUT Cyber CTF

The system boundaries, the external and internal integration points, their contracts and their failure behaviour. This document covers everything the platform talks to other than its own database.

**Status:** approved design reflecting decisions D-01 to D-15 (accepted 2026-12-15). Nothing is integrated or implemented yet. Hosting and deployment topology is explicitly out of scope ([SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md) §9).

---

## 1. Integration points

| # | Integration | Direction | Needed for | Status |
|---|---|---|---|---|
| I1 | React SPA ↔ Django API | bidirectional | All product features | Required |
| I2 | Django ↔ PostgreSQL | bidirectional | All persistent data | Required |
| I3 | Django ↔ private file storage | bidirectional | Challenge attachments, identity documents | Required |
| I4 | Django → email delivery (SMTP or provider API) | outbound | Verification, decisions, recovery, reminders | Required (provider not chosen) |
| I5 | Django ↔ Redis | bidirectional | Optional cache, shared counters | Not required initially |
| I6 | Django ↔ Celery worker | enqueue | Optional background jobs | Not required initially |
| I7 | Django ↔ live challenge targets | outbound + admin | Live challenges | Not in the first release (D-09 accepted: static only); future work under the isolation rules in §8 |
| I8 | Django ↔ CTFd | — | External CTF engine | Rejected — D-01 accepted: custom Django CTF engine is the single source of truth; no CTFd integration or synchronisation |
| I9 | KIUT Digital Club website | none | — | Forbidden: independence requirement |

---

## 2. I1 — Frontend ↔ API

**Contract:** the versioned JSON API under `/api/v1/`, specified in [API_SPECIFICATION.md](../api/API_SPECIFICATION.md).

| Aspect | Rule |
|---|---|
| Protocol | HTTPS only outside local development |
| Authentication | Django server-side session cookie with `HttpOnly`, `Secure`, `SameSite=Lax`; CSRF on every state-changing request (D-02 accepted). No JWT or header token authentication |
| CORS | Exact frontend origin allow-list; no wildcard with credentials |
| Format | JSON; multipart only for uploads |
| Versioning | URL path major version; additive changes stay in `v1` |
| Errors | The uniform error envelope ([API_ERROR_CONVENTIONS.md](../api/API_ERROR_CONVENTIONS.md)) |
| Frontend isolation | The SPA knows nothing about Django internals; it uses only the documented API |

**Failure behaviour:** a network or 5xx error shows a retry state for safe GET requests; mutations show an explicit failure and do not pretend success. The frontend never retries a flag submission automatically in a way that could double-submit.

---

## 3. I2 — Django ↔ PostgreSQL

| Aspect | Rule |
|---|---|
| Authority | PostgreSQL holds all authoritative data; the application is the only writer |
| Access | Database not reachable from the internet; application credentials restricted to one database and user |
| Transactions | Flag validation, solve, ledger, first blood, quota reservation, check-in and decisions use the transaction rules in [BACKEND_ARCHITECTURE.md](BACKEND_ARCHITECTURE.md) §6 |
| Migrations | Versioned and reviewed; no manual schema edits |
| Backup | Point-in-time recovery and tested restore before the event ([DATA_PROTECTION.md](../security/DATA_PROTECTION.md)) |
| Failure behaviour | If the database is unavailable, writes fail closed; the API returns a generic 503/500 with no internal detail |

---

## 4. I3 — Private file storage

Two file kinds with different sensitivity share one storage abstraction.

| Kind | Prefix / bucket | Who may read | Delivery |
|---|---|---|---|
| Challenge attachments | private challenge prefix | Approved competitors while the event is `ACTIVE` or `FROZEN` and the challenge is open; staff with `challenge.file`; never guests or unauthenticated visitors | Authenticated API streaming, `Content-Disposition: attachment`, no-store cache; removed from active storage at event `ARCHIVED` (D-12) |
| Identity documents | private document prefix, separate from challenge files | Staff with `registration.review` | Authenticated API streaming to an authorised viewer; each access audited |

| Aspect | Rule |
|---|---|
| Interface | A small storage adapter in the backend; the application never depends on a provider-specific SDK outside that adapter |
| Upload validation | Content type from bytes, extension allow-list, size cap per kind; generated storage key |
| Public files | Event logos and static app assets only; never challenge content or documents |
| Deletion | Through an audited service; retention per D-12 (attachments removed at event `ARCHIVED`) and D-15 (identity documents event end + 14 days unless a dispute is open; backups expire under the documented backup-retention cycle and deletion is re-applied after restore) ([DATA_PROTECTION.md](../security/DATA_PROTECTION.md)) |
| Failure behaviour | If storage is unavailable, downloads return an error; uploads fail without creating a database record pointing to a missing file |

The concrete storage backend (local private directory in development, object storage in production) is an implementation decision and is not fixed by this document. See [ADR-008](../decisions/ADR-008-FILE-STORAGE.md).

---

## 5. I4 — Email delivery

| Aspect | Rule |
|---|---|
| Purpose | Email verification, decision notifications, password recovery, event reminders |
| Trigger | After the database transaction commits; a failed email never rolls back a registration or approval |
| Interface | A notification service with a `send(template, recipient, context)` function; the provider sits behind it |
| Content | No password, no session token in plain text except the single-use link token, no flags; minimal personal data |
| Security | Links use a single-use time-limited token; the reset/verification token is hashed at rest |
| Failure behaviour | Delivery failures are logged without secrets and retried or surfaced to admins; an admin can resend a verification or recovery message. If email is down during an event, an admin with the right permission can manually confirm identity and activate the account with an audit entry |
| Provider | Not chosen. SMTP or a transactional email provider; configured by environment variables |

---

## 6. I5 — Redis (optional)

**Status:** not required for the first release. Listed so its boundary is clear before anyone adds it.

| Candidate use | Boundary rule |
|---|---|
| Cache of derived leaderboard/catalogue payloads | PostgreSQL is authoritative; losing the cache changes nothing except speed |
| Shared rate-limit counters | Durable security limits (login, submission) stay in the database; Redis is only a fast first layer |
| Session store | Optional; if used, losing Redis logs users out but does not lose competition data |

**Forbidden:** storing scores, solves, registrations, tickets or flags only in Redis. The cache key carries the event id and a version; invalidation happens on the write path that changes the underlying data.

---

## 7. I6 — Celery (optional)

**Status:** not required for the first release.

| Candidate task | Boundary rule |
|---|---|
| Email sending | Called after commit; task is idempotent with a dedupe key |
| Stale registration expiry | Calls the same `registrations.expire_stale_registrations` service; idempotent |
| Projection consistency rebuild | Calls `leaderboard.recalculate_projection`; never the only update path |

Workers use the same Django settings, services and database. A task must not bypass authorisation or audit. Queue and broker configuration (Redis or another broker) is not chosen here.

---

## 8. I7 — Live challenge targets (future)

**Status:** deferred. Live challenge targets are not deployed in the first release (D-09 accepted: static challenges only). The requirements below apply to any future approved live deployment.

The platform must not expose its own infrastructure to vulnerable challenge execution. This section defines the **security boundary and application-side contract** for a future integration. It does not design a hosting or provisioning system.

### 8.1 Boundary

```mermaid
flowchart LR
    subgraph Platform["Platform network (trusted)"]
        API[Django API]
        DB[(PostgreSQL)]
        FS[(Private files)]
    end
    subgraph ChallengeNet["Live challenge network (hostile by definition)"]
        T1[Challenge target A<br/>competitor 1]
        T2[Challenge target A<br/>competitor 2]
        T3[Challenge service B]
    end
    C1[Competitor browser] -->|open challenge| API
    C1 -->|connect to target| T1
    API -.->|limited provisioning API<br/>if approved| PROV[Provisioner]
    PROV --> T1
    PROV --> T2
    T1 -. "MUST NOT reach" .-> API
    T1 -. "MUST NOT reach" .-> DB
    T1 -. "MUST NOT reach" .-> FS
    T1 -. "MUST NOT reach" .-> T2
```

### 8.2 Requirements for any future live integration

| Area | Requirement |
|---|---|
| Network isolation | Targets run in a separate network segment with no route to the API, database, session store, private storage, or another competitor's instance |
| Challenge identity | A target belongs to a challenge and, where the challenge type requires it, to one competitor; the mapping is recorded on the platform |
| Access authorisation | The platform decides who may receive connection details; connection details are returned only to authorised competitors while the challenge is open |
| Lifecycle | The platform records instance state (requested, running, expired, destroyed) and who triggered it. Lifecycle events are audited |
| Resource limits | CPU, memory, disk and lifetime caps per instance; limits are configured outside the target |
| Credentials | No platform database credentials, signing keys or session secrets exist in the challenge environment. Flags are per-instance where the design requires it |
| Provisioning interface | If automated, a narrowly scoped internal API authenticated with a dedicated credential, accepting only defined operations (create, status, extend, destroy) and never general database or filesystem access |
| Flag linkage | A per-instance flag is generated and stored on the platform side; the target holds only its own copy; a destroyed instance's flag is invalidated |
| Competitor exposure | The target address is the only address a competitor needs; the platform never proxies raw target traffic through its own origin |

### 8.3 Application-side model hooks

Live challenges are excluded from the first release (D-09 accepted: static challenges only). The challenge record keeps `delivery_type = STATIC` in the first release; `LIVE` and `live_config` are reserved and must remain unused. If a future live deployment is approved, a dedicated provisioner module (inside or beside `challenges`) must own the integration after a separate design, threat model and security review; the rest of the platform only sees "challenge is open, here is connection info".

**Do not** run vulnerable challenge code on the application host, attach a live target to the same database, or accept a target's self-reported solve without the platform validating the flag.

---

## 9. I8 — CTFd (rejected — D-01 accepted)

The analysis is in [ADR-002](../decisions/ADR-002-CTF-ENGINE.md). D-01 accepts a custom Django CTF engine as the single source of truth; there is no CTFd integration or synchronisation dependency. The historical constraints below are kept only as the record of why integration was rejected:

- CTFd is a Flask application. Its plugin interface is Python code loaded into the CTFd process (`load(app)`), and the official documentation states the plugin interface is under development and can change.
- CTFd webhooks are only available in certain hosted tiers and CTFd Enterprise; they are not a general self-hosted integration path.
- CTFd keeps its own user table, scoring tables and challenge model. A Django platform would need a second identity mapping, and either SSO or a shared secret to trust CTFd solves.
- Any integration would create two sources of truth for scores, or require the Django platform to accept CTFd's solve events as authoritative — which conflicts with the confirmed principle that this platform's backend is authoritative.

This historical analysis is kept to show the cost of the rejected option; it is not a plan. Any CTFd-like integration would conflict with the accepted D-01 decision (one identity model, one authoritative data model, one transaction covering solve, ledger and first blood).

---

## 10. I9 — KIUT Digital Club website

There is no integration. The CTF platform has no shared login, shared database, shared session or code dependency on the existing Digital Club website. The association is organisational only (the club organises the event). This is a confirmed requirement (C-02) and a repository boundary rule in [AGENTS.md](../../AGENTS.md).

---

## 11. Integration failure matrix

| Integration down | Impact | Behaviour |
|---|---|---|
| PostgreSQL | No reads or writes | Fail closed; generic error |
| Private storage | Uploads and downloads fail | No registration or challenge record points to a missing file; error shown |
| Email | Notifications delayed or missing | Core flows (registration, approval, competition) continue; admin resend/manual path |
| Redis (if used) | Slower responses; non-durable throttles reset | Competition data unaffected |
| Celery (if used) | Queued jobs delayed | Critical paths are synchronous, so only notifications/expiry delayed |
| Live challenge target (future) | Challenge unusable | Challenge marked unavailable by admin; submissions still validated against stored flag |
| Frontend | Not reachable | API remains the authority; no server-side dependency on the SPA |

---

## Related documents

- [System architecture](SYSTEM_ARCHITECTURE.md)
- [Backend design](BACKEND_DESIGN.md)
- [API specification](../api/API_SPECIFICATION.md)
- [ADR-002 CTF engine](../decisions/ADR-002-CTF-ENGINE.md), [ADR-008 File storage](../decisions/ADR-008-FILE-STORAGE.md), [ADR-009 Challenge isolation](../decisions/ADR-009-CHALLENGE-ISOLATION.md)
- [Security boundaries](../security/SECURITY_BOUNDARIES.md)
