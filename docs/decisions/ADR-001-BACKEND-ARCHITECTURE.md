# ADR-001 — Backend Architecture: Modular Monolith

| Field | Value |
|---|---|
| ADR number | 001 |
| Title | Backend architecture: modular monolith |
| Status | **Accepted** (confirmed technology direction: Python + Django + Django REST Framework, modular monolith) |
| Date | 2026-12-15 |
| Decision owner | Project owner (technology direction confirmed in the project brief) |
| Related | [Backend design](../architecture/BACKEND_DESIGN.md), [Module dependencies](../architecture/MODULE_DEPENDENCIES.md), [Backend architecture](../architecture/BACKEND_ARCHITECTURE.md) |

---

## Context

KIUT Cyber CTF is a competition platform with a small development team (and coding agents) and a strong need for transactional correctness: registration slot reservation, flag validation, solve recording, score ledger and first-blood assignment must be atomic. The product has three audiences (competitor, guest, administrator) and a single event at a time per competition, with multiple events supported over time.

The confirmed technology direction is React + TypeScript frontend, Python + Django + Django REST Framework backend, PostgreSQL, and a **modular monolith**. The platform must remain independent of the KIUT Digital Club website.

## Options considered

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| **A. Modular monolith (chosen)** | One Django project, ten focused applications with explicit boundaries | Transactions span domain concerns in one database; simple operations; one deployment unit; easy for a small team and agents to reason about | Requires discipline to keep boundaries; scaling is vertical or by replicating the monolith first |
| B. Microservices | Separate services for registration, challenges, scoring, etc. | Independent scaling and deployment | Distributed transactions for solve + ledger + first blood; harder security boundaries; more infrastructure and failure modes for a small team |
| C. Serverless functions | Small functions per endpoint | Pay-per-use scaling | Poor fit for long transactions and stateful competition logic; cold starts; hard local testing |
| D. Layered monolith without module boundaries | One Django app with everything | Fastest to start | Business rules duplicated, circular dependencies, security checks missed |

## Decision

Adopt **Option A**: a modular monolith in Django with ten applications — `accounts`, `events`, `universities`, `registrations`, `challenges`, `submissions`, `scoring`, `leaderboard`, `administration`, `audit` — and a strict internal structure:

- Views handle HTTP only; serialisers validate shape; services own rules, state guards, object-level authorisation and transactions.
- One application owns each table; cross-app calls go through the owner's service/selector interface.
- The dependency graph is one-directional (see [MODULE_DEPENDENCIES.md](../architecture/MODULE_DEPENDENCIES.md)).
- `administration` is a thin composition layer; `audit` and `accounts` are leaves.
- PostgreSQL is the single authoritative datastore. Redis and Celery are optional and not introduced until a documented need exists.

## Rationale

- **Transactions are the requirement.** "Flag correct + solve recorded + ledger entry + first blood + projection refresh" must be one atomic unit. One process and one database is the simplest correct design; in a microservice split this becomes distributed locking or sagas.
- **Team size and maintenance.** One deployable backend, one test suite, one migration path. A small team can hold the whole model in mind.
- **Security boundary.** One authoritative backend makes permission checks and audit consistent; there is no second service holding identity or scores.
- **Fit with the requirements.** The brief explicitly prefers a modular monolith and says not to introduce microservices unnecessarily.
- **Agent-friendliness.** Clear module ownership and documented calls make it easier for future coding agents to change one area without breaking another.

## Consequences

- Positive: atomic scoring and registration; simple local development; single audit trail; easy backup/restore story.
- Negative: module boundaries require review and an import linter; scaling is by running more application processes against one database, with shared rate-limit state moved to the database or (optionally) Redis.
- Neutral: a future split of a module into a service is possible if a measured need appears, but it is not planned and would require a new ADR.

## Security implications

- The monolith is the single enforcement point; a missed permission check affects one service, not an inter-service boundary.
- Services enforce authorisation even when called by commands or tasks, so background jobs cannot bypass checks.
- The framework admin is restricted and is not the administrative product surface.
- Secrets and flags stay in one server-side process boundary ([SECURITY_BOUNDARIES.md](../security/SECURITY_BOUNDARIES.md)).

## Alternatives rejected

- **Microservices (B):** rejected for distributed transaction complexity, added infrastructure and no current scaling need. Reconsider only with a measured need and an approved ADR.
- **Serverless (C):** rejected for transactional and operational reasons.
- **Unstructured monolith (D):** rejected because duplicated rules and hidden coupling are the main correctness risk in a competition platform.

## Approval required

None for the modular monolith itself: it is the confirmed technology direction. Any later proposal to introduce Redis or Celery should reference [SYSTEM_ARCHITECTURE.md](../architecture/SYSTEM_ARCHITECTURE.md) §6 and confirm a concrete need.

---

## Related documents

- [Backend design](../architecture/BACKEND_DESIGN.md)
- [Backend architecture](../architecture/BACKEND_ARCHITECTURE.md)
- [Module dependencies](../architecture/MODULE_DEPENDENCIES.md)
- [Decision register](../planning/DECISION_REGISTER.md)
