# Backend Architecture — KIUT Cyber CTF

A modular monolith in Django and Django REST Framework. This document defines the application boundaries, the internal layering, and the rules that keep competition logic in one place.

Nothing here is implemented. It is the target structure.

---

## 1. Project layout (target)

```text
backend/
├── config/                 # settings, root urls, asgi/wsgi entry points
│   ├── settings/           # base, development, test, production
│   ├── urls.py
│   └── asgi.py, wsgi.py
├── apps/
│   ├── accounts/           # identity, sessions, profiles, admin permissions
│   ├── events/             # event configuration and lifecycle
│   ├── universities/       # universities and allocations
│   ├── registrations/      # applications, reservations, verification, decisions
│   ├── challenges/         # categories, challenges, attachments, hints, flags
│   ├── submissions/        # attempts and validation workflow
│   ├── scoring/            # rules, ledger, first blood
│   ├── leaderboard/        # standings projection and results
│   ├── administration/     # admin operations and permission wiring
│   └── audit/              # append-only activity log
├── common/                 # shared primitives: errors, pagination, time utils, mixins
└── tests/                  # cross-application and end-to-end API tests
```

Each application follows the same internal shape:

```text
app/
├── models.py            # persistent state and database constraints
├── services/            # business rules; the only place rules live
├── selectors.py         # read queries used by views (optional, when reads get complex)
├── serializers.py       # input validation and role-specific output shapes
├── permissions.py       # function-level permission classes for this app
├── views.py             # HTTP concerns only
├── urls.py              # routes mounted under /api/v1/
├── admin.py             # framework admin, restricted
├── migrations/
└── tests/
```

## 2. Layering rules

```mermaid
flowchart TD
    V[View / ViewSet] -->|validate input| S[Serializer]
    V -->|call with the authenticated actor| SV[Service / Selector]
    SV -->|enforce rules| M[Models and constraints]
    SV --> A[Audit write]
    SV --> O[Other app services]
    M --> DB[(PostgreSQL)]
    V -.must not.-> M
    S -.must not.-> M
```

| Rule | Reason |
|---|---|
| Views contain no competition rules. They authenticate, validate shape, call one service, and serialise the result. | Rules must not be duplicated per endpoint. |
| Serializers validate **shape and format**, not competition state. | A second endpoint would otherwise need a copy of the same check. |
| Services receive an explicit `actor` and target objects. They never read `request` internals beyond what the view passes. | Keeps services callable from management commands, Celery tasks and tests. |
| Models hold constraints and small invariants (unique solve per competitor/challenge, unique ticket reference). | The database is the last line of defence. |
| Cross-application calls go through the other application's service functions, never through its models directly. | Prevents hidden coupling. |
| No application imports from `views` or `urls` of another application. | Avoids circular structure. |

## 3. Application responsibilities

| Application | Owns | Does not own |
|---|---|---|
| `accounts` | User model, credentials, sessions, account lifecycle, admin permission assignment, profile | Event registration, quotas, scoring |
| `events` | Event record, schedule, configuration, state machine and transition guards | Challenge content, registration decisions |
| `universities` | University records, competitor and guest allocations, capacity arithmetic | Who registered, which slot is held |
| `registrations` | Applications, slot reservation, verification data, approve/reject decisions, ticket issuance trigger | Quota values, ticket validation at the venue |
| `challenges` | Categories, challenges, attachments, hints, flag storage and matching rules, availability and publication | Points awarded, solve records |
| `submissions` | Attempt records, validation pipeline, per-user submission throttling | Point calculation, leaderboard state |
| `scoring` | Scoring policy per event, ledger entries, corrections, first blood assignment | Ranking order, display |
| `leaderboard` | Standings computation, snapshots, published results | Raw scores, ledger entries |
| `administration` | Administrative endpoints, permission wiring, workflows that span applications | Domain rules of other apps |
| `audit` | Append-only activity records and their read API | Business decisions |

### Boundary notes

- **Tickets** live in `registrations` because a ticket is a consequence of an approved registration, and its validity depends on that registration's status. This is a deliberate choice; see [TICKETS_AND_CHECK_IN.md](../modules/TICKETS_AND_CHECK_IN.md).
- **Hints** live in `challenges` because they are challenge content. Hints are free in the first release, with an optional per-challenge access limit (D-06).
- **Leaderboard** is a projection over `scoring`. It must be rebuildable from the ledger at any time. If the projection and the ledger disagree, the ledger wins.
- **`administration`** is thin by design. It wires permissions and composes service calls; it must not become a second home for business rules.

## 4. Request lifecycle inside the API

```mermaid
sequenceDiagram
    participant R as Request
    participant MW as Middleware
    participant P as Permission classes
    participant V as View
    participant SZ as Serializer
    participant S as Service
    participant DB as PostgreSQL
    R->>MW: HTTP request
    MW->>MW: security headers, CORS, session, CSRF, throttle
    MW->>P: authenticated principal
    P->>P: function-level authorisation
    P->>V: allowed
    V->>SZ: validate payload shape
    SZ-->>V: validated data
    V->>S: service(actor, target, validated data)
    S->>S: state guards + object-level authorisation
    S->>DB: BEGIN ... COMMIT
    S->>S: audit entry
    S-->>V: domain result
    V-->>R: role-filtered response
```

## 5. The service contract

Every service function that matters follows the same shape:

```text
name(actor, ..., data) -> result
```

Requirements:

1. **Actor is explicit.** Never read the current user from a thread-local inside a service. Pass the authenticated principal.
2. **Authorisation is inside.** A service that can be called from an admin endpoint, a management command and a test must check the actor's permission itself.
3. **State guards are inside.** Check the event state and challenge availability in the service, not in the view.
4. **Transactions belong to the service.** Use a single atomic block for a multi-record invariant.
5. **Audit is inside.** The service writes the audit entry in the same transaction as the change, or outbox-style immediately after commit if the change must not fail for auditing reasons. Never leave a privileged change unrecorded.
6. **Errors are typed.** Raise domain exceptions (`CapacityExhausted`, `CompetitionClosed`, `AlreadySolved`, `TicketInvalid`) that the API maps to stable error codes.

## 6. Transactions and locking

| Operation | Mechanism | Why |
|---|---|---|
| Slot reservation | `SELECT ... FOR UPDATE` on the allocation row, or a conditional `UPDATE ... WHERE occupied < limit` returning row count | Two simultaneous registrations must not both take the last seat |
| Flag validation and solve creation | `transaction.atomic()`; rely on the unique constraint on (competitor, challenge); lock the challenge row to serialise first-blood detection | Duplicate points and two "first" solvers must be impossible |
| First-blood assignment | Conditional update of `first_blood_at` where it is `NULL` inside the same transaction | Only one solver can win the race |
| Score correction | Insert a new ledger row; recompute the affected total inside the transaction | History must remain append-only |
| Ticket check-in | Conditional update `WHERE checked_in_at IS NULL` and check affected rows | Single use must be enforced by the database, not by a read-then-write |
| Quota change | Validate against current occupancy, then update, in one transaction | An allocation cannot silently fall below occupancy |

Do not use `SELECT` followed by `UPDATE` without locking for any of these. Optimistic retry is acceptable for the slot path only if the retry limit is explicit and the failure is reported.

## 7. Flag storage

- Each challenge stores its expected flag in a form that is not returned by any read serializer.
- Matching is performed in a dedicated comparison utility so that case sensitivity, whitespace trimming and optional prefix rules are configured in one place per challenge.
- If flags are stored hashed for confidentiality, the challenge record keeps the comparison configuration (prefix rule, case rule) because hashing removes the ability to normalise later. The storage form is a technical decision to be confirmed at implementation time, not a requirement of this document.
- Flags are excluded from: DRF serializers, the framework admin list views, logs, error messages and audit entries.
- Rotating a flag is an audited action; existing solves remain valid unless a correction is posted separately.

## 8. Authorization placement

| Check | Where |
|---|---|
| Is the caller authenticated? | Middleware / DRF authentication |
| May this role call this endpoint at all? | Permission class on the view |
| May this actor act on **this** object? | Service, before the write |
| Is the field visible to this role? | Serializer selection by role |
| Is the operation valid for the current state? | Service guard |

Guests must never depend on the absence of a UI element. The absence of a description field in a guest serialiser is the enforcement; the hidden UI is a consequence.

## 9. File handling

| File kind | Storage | Delivery |
|---|---|---|
| Challenge attachments | Private storage outside the web root | Authenticated endpoint, competitor role only, permission checked per challenge |
| Identity documents | Private storage, separate prefix from challenge files | Admin endpoint with `registration.review` |
| Event logos and public images | Public media | Direct serving, no sensitive content |

Rules: validate type by content, not only extension; enforce per-kind size limits; generate storage names (never trust the client filename); never serve private files with a static file server path that bypasses authorisation.

## 10. Settings and configuration

| Kind | Where it lives |
|---|---|
| Secrets (`SECRET_KEY`, database credentials, email credentials) | Environment variables, never in the repository |
| Competition rules (quotas, scoring mode, hint policy) | Database, editable by administrators |
| Security switches (`SECURE_*`, cookie flags, CORS origins, upload limits) | Settings, different per environment |

Configuration that an administrator must change during an event is **not** a settings value.

## 11. Framework admin

Django's built-in admin is convenient but broad. If enabled:

- Restrict it to trusted staff, require MFA, and do not expose it on the same path as the public API.
- Do not register models that expose flags, identity documents, or session data in list views.
- Do not use it as the primary administrative product. The documented administrative modules are the product surface.

## 12. Decision status and implementation open items

| Topic | Status |
|---|---|
| Server-side session cookie authentication with CSRF | Resolved — D-02 accepted |
| Dynamic scoring formula | Resolved — D-03 accepted: fixed and logarithmic decay, frozen awards, formula in ADR-006 |
| Scoreboard freeze | Resolved — D-14 accepted: optional per event, default OFF; hides public live leaderboard and live solve feed; submissions continue |
| Live challenge provisioning and isolation | Resolved — D-09 accepted: static challenges only in the first release; live targets deferred |
| Whether Redis or Celery are introduced | Engineering choice, only with a documented need ([SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md) §6) |
| Flag storage form (hashed vs plaintext-at-rest with strict access) | To be confirmed at implementation |
| Registration of a person without a university | Open owner decision D-16 |

## Related documents

- [System architecture](SYSTEM_ARCHITECTURE.md)
- [Backend design](BACKEND_DESIGN.md) — per-application services, rules and tests
- [Module dependencies](MODULE_DEPENDENCIES.md)
- [API architecture](API_ARCHITECTURE.md) · [API specification](../api/API_SPECIFICATION.md)
- [Database design](DATABASE_DESIGN.md) · [Database architecture](../database/DATABASE_ARCHITECTURE.md)
- [Access control](../security/ACCESS_CONTROL.md) · [Authorization design](../security/AUTHORIZATION_DESIGN.md)
- [Development standards](../development/DEVELOPMENT_STANDARDS.md)
- [ADR-001 Backend architecture](../decisions/ADR-001-BACKEND-ARCHITECTURE.md)
