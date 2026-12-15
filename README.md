# KIUT Cyber CTF

An independent Capture The Flag (CTF) competition platform for **KIUT Digital Club**.

KIUT Cyber CTF is a competition platform. KIUT Digital Club organises cybersecurity competitions with it. It is a separate product from the existing KIUT Digital Club website. It has its own codebase, backend, database, authentication, administration system and competition data. It has no code dependencies on the Digital Club website repository.

> **Project status: documentation and foundation stage.**
> No application code exists yet. This repository currently contains the project documentation only. The React frontend, the Django backend, the database and every platform feature are **not** implemented.

- **Repository:** https://github.com/Smarderve/CTF_DigitalClub
- **Organising institution:** KIUT Digital Club
- **Competition format:** individual (no teams)
- **Documentation index:** [docs/README.md](docs/README.md)
- **Architecture baseline:** [docs/architecture/ARCHITECTURE_BASELINE.md](docs/architecture/ARCHITECTURE_BASELINE.md)
- **Rules for coding agents:** [AGENTS.md](AGENTS.md)

---

## Why this platform exists

KIUT Digital Club needs more than a scoreboard. A real competition needs controlled registration with university quotas, verified participants, secure challenge delivery, trusted scoring, an accurate leaderboard, and a physical venue check-in process for people who attend on site.

Existing platforms such as CTFd, Hack The Box, TryHackMe and CTFzone show what competitors expect from a CTF. They are references for functionality and experience only. KIUT Cyber CTF is not a copy of their interfaces or implementations, and it is not a deployment of their software.

The goal is a platform that can run an actual competition: competitors play online through the platform while they sit in the competition venue, guests follow the competition live, and administrators control the whole event.

## Main features (planned)

| Area | What it covers |
|---|---|
| Event registration | Event-specific accounts, competitor and guest registration, document upload, admin verification, approval or rejection |
| University allocations | Configurable competitor and guest quotas per university, automatic slot reservation, safe handling of simultaneous registrations |
| Competition lifecycle | Defined states from creation to published results, enforced by the backend |
| Challenge engine | Categories, challenges, attachments, hints, flags, static and live challenge delivery |
| Submissions | Server-side flag validation, attempt recording, eligibility checks, rate limits |
| Scoring | Hybrid fixed and dynamic scoring, score ledger, administrative corrections with audit trail |
| First blood | Accurate first-solver detection under concurrent correct submissions |
| Leaderboard | Rankings from trusted server data, tie-breaking rules, public and final standings |
| Spectator experience | A real guest dashboard with public metadata, never partial competitor data |
| Administration | Competition configuration, quotas, registrations, challenges, scoring, monitoring, announcements, audit logs |
| Tickets and check-in | Unique QR event tickets, backend validation, single-use venue check-in |
| Live updates | Competition activity feed, leaderboard refresh and announcements |

## User categories

| Category | Summary |
|---|---|
| **Competitor** | An approved participant. Plays individually. Sees challenge content, submits flags, tracks their own score and solves. |
| **Guest / spectator** | An approved attendee who does not compete. Sees public metadata, leaderboard, solve activity and announcements. Cannot see descriptions, hints, files or flags. |
| **Administrator** | Operates the event. Manages configuration, registrations, quotas, challenges, scoring, tickets and audit records, with separated permissions. |

The full permission matrix is in [docs/product/USER_ROLES_AND_PERMISSIONS.md](docs/product/USER_ROLES_AND_PERMISSIONS.md).

## Technology direction

| Layer | Choice | Notes |
|---|---|---|
| Frontend | React + TypeScript | Standalone single-page application. Talks to the backend only through a versioned API. |
| Backend | Python + Django + Django REST Framework | Modular monolith. No microservices. |
| Database | PostgreSQL | Source of truth for all competition data. |
| Cache / temporary state | Redis (under consideration) | Not a current requirement. Purpose documented in the architecture. |
| Background jobs | Celery (under consideration) | Not a current requirement. Purpose documented in the architecture. |

Redis and Celery are architectural recommendations. Do not add them before a concrete need exists. See [docs/architecture/SYSTEM_ARCHITECTURE.md](docs/architecture/SYSTEM_ARCHITECTURE.md).

## Architecture in one paragraph

The backend is the only authority. The frontend is a client that renders data and sends requests. Every decision that matters to the competition — who the user is, what their role is, whether the competition is open, whether they may submit, whether a flag is correct, how many points a solve is worth, who solved first — is made and enforced on the server. The frontend never sends points, ranks, user IDs or solved states, and the backend ignores them if it receives them.

```mermaid
flowchart LR
    C[Competitor browser] --> FE[React + TypeScript SPA]
    G[Guest browser] --> FE
    A[Administrator browser] --> FE
    FE -->|HTTPS JSON /api/v1/| API[Django REST Framework]
    API --> APP[Django applications<br/>accounts, events, universities,<br/>registrations, challenges,<br/>submissions, scoring,<br/>leaderboard, administration, audit]
    APP --> DB[(PostgreSQL)]
    APP -.optional.-> R[(Redis)]
    APP -.optional.-> W[Celery workers]
```

## Documentation map

Start with [docs/README.md](docs/README.md). The short version:

| Folder | Contents |
|---|---|
| [docs/product/](docs/product/README.md) | What the product is, requirements, roles, user flows, competition lifecycle |
| [docs/architecture/](docs/architecture/) | System overview plus detailed backend, frontend, module-dependency, data-flow and integration design |
| [docs/database/](docs/database/) | Logical database design, ER diagrams, data dictionary, integrity rules |
| [docs/api/](docs/api/) | Endpoint-level API contract, permission matrix, error conventions |
| [docs/modules/](docs/modules/) | Behaviour of each functional area |
| [docs/workflows/](docs/workflows/) | Registration, challenge access, submission/scoring, leaderboard, ticket/check-in flows |
| [docs/security/](docs/security/) | Security architecture, authentication and authorization design, threat model, boundaries, data protection, security testing |
| [docs/development/](docs/development/) | Development standards, testing strategy, Git workflow, project structure |
| [docs/planning/](docs/planning/) | Roadmap, implementation phases, decision register, owner decisions, architecture review, readiness, risk assessment, known risks |
| [docs/decisions/](docs/decisions/) | Architecture decision records (ADR-001 to ADR-010) |
| [docs/references/](docs/references/) | Technical sources used to support decisions |

**Key documents to read first:**

1. [Product overview](docs/product/PRODUCT_OVERVIEW.md)
2. [Requirements](docs/product/REQUIREMENTS.md)
3. [User roles and permissions](docs/product/USER_ROLES_AND_PERMISSIONS.md)
4. [Architecture baseline](docs/architecture/ARCHITECTURE_BASELINE.md) — confirmed, recommended-pending and deferred items
5. [Owner decisions](docs/planning/OWNER_DECISIONS.md) and [decision register](docs/planning/DECISION_REGISTER.md) — the open questions, so you do not assume an answer.

## What is decided and what is not

**Confirmed:** product purpose, independence from the Digital Club website, the three user categories, individual competition, the registration-approval model, configurable university quotas with the 5/5/10 starting policy, backend authority, a versioned API, the proposed Django module boundaries, and a documentation-first start.

**Not decided:** the CTF engine (custom Django versus CTFd), session-cookie versus token authentication, the dynamic scoring formula, tie-breaking rules, the exact registration fields, hint rules, slot-release rules, the real-time transport, live challenge infrastructure, the final admin role model, ticket revocation/reissue policy, attachment retention, public leaderboard display, scoreboard freeze usage, and data retention periods. The current review and recommendations are in [docs/planning/OWNER_DECISIONS.md](docs/planning/OWNER_DECISIONS.md).

Every open decision is tracked in [docs/planning/DECISION_REGISTER.md](docs/planning/DECISION_REGISTER.md). Do not treat a recommendation in these documents as an approved decision.

## Working on the repository

Read [AGENTS.md](AGENTS.md) before you change anything. It sets the repository boundary, the authority rules, the Git safety rules and the documentation-update rule.

Summary: documentation only for now. Do not scaffold the application, do not install dependencies, and **never push, deploy or publish** without explicit authorization from the project owner.

## License and ownership

KIUT Cyber CTF is developed for KIUT Digital Club. Licensing is not yet decided (see [KNOWN_RISKS.md](docs/planning/KNOWN_RISKS.md)).
