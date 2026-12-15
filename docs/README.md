# KIUT Cyber CTF — Documentation

This folder holds the project documentation. It is the shared source of truth for developers and coding agents. Read the documents here before you write code.

**Repository:** https://github.com/Smarderve/CTF_DigitalClub · **Root entry point:** [../README.md](../README.md) · **Agent rules:** [../AGENTS.md](../AGENTS.md)

The project is at the documentation and foundation stage. Nothing described here is implemented yet.

---

## How to read this documentation

There are three kinds of statements in these documents, and they are always labelled:

| Label | Meaning |
|---|---|
| **Requirement** | Confirmed by the project owner. Build it as written. |
| **Proposed / Recommended** | A technical suggestion from this documentation. It is not approved. Confirm it before treating it as fixed. |
| **Open decision** | Not decided. Tracked as `D-xx` in the [decision register](planning/DECISION_REGISTER.md). Do not assume an answer. |

When in doubt, the decision register wins.

## Suggested reading order

1. [Product overview](product/PRODUCT_OVERVIEW.md) — what the platform is.
2. [Requirements](product/REQUIREMENTS.md) — the functional and non-functional requirements.
3. [User roles and permissions](product/USER_ROLES_AND_PERMISSIONS.md) — who may do what.
4. [User flows](product/USER_FLOWS.md) — how people move through the product.
5. [Competition lifecycle](product/COMPETITION_LIFECYCLE.md) — states and transitions.
6. [System architecture](architecture/SYSTEM_ARCHITECTURE.md) — components and trust boundaries.
7. Then the module documents for the area you will work on.

## Document map

### Product

| Document | Purpose |
|---|---|
| [PRODUCT_OVERVIEW.md](product/PRODUCT_OVERVIEW.md) | Vision, problem, audience, scope, non-goals |
| [REQUIREMENTS.md](product/REQUIREMENTS.md) | Numbered functional and non-functional requirements, acceptance criteria |
| [USER_ROLES_AND_PERMISSIONS.md](product/USER_ROLES_AND_PERMISSIONS.md) | The permission matrix for competitors, guests and administrators |
| [USER_FLOWS.md](product/USER_FLOWS.md) | Registration, approval, solve, check-in and admin workflows with diagrams |
| [COMPETITION_LIFECYCLE.md](product/COMPETITION_LIFECYCLE.md) | Competition states, transitions, guards and deadline enforcement |

### Architecture

| Document | Purpose |
|---|---|
| [SYSTEM_ARCHITECTURE.md](architecture/SYSTEM_ARCHITECTURE.md) | Components, data flow, trust boundaries, optional infrastructure |
| [FRONTEND_ARCHITECTURE.md](architecture/FRONTEND_ARCHITECTURE.md) | React application structure, routing, state, API client, UI states |
| [BACKEND_ARCHITECTURE.md](architecture/BACKEND_ARCHITECTURE.md) | Django applications, layering, service boundaries, transactions |
| [API_ARCHITECTURE.md](architecture/API_ARCHITECTURE.md) | Versioned API areas, resources, authorisation and validation per area |
| [DATABASE_DESIGN.md](architecture/DATABASE_DESIGN.md) | Conceptual entities, relationships, constraints, derived vs historical data |

### Modules

| Document | Purpose |
|---|---|
| [AUTHENTICATION.md](modules/AUTHENTICATION.md) | Accounts, login, sessions, recovery, MFA, account lifecycle |
| [REGISTRATION_AND_VERIFICATION.md](modules/REGISTRATION_AND_VERIFICATION.md) | Event registration, verification, approval and rejection |
| [UNIVERSITY_ALLOCATIONS.md](modules/UNIVERSITY_ALLOCATIONS.md) | Quotas, slot reservation, concurrency safety |
| [CHALLENGE_ENGINE.md](modules/CHALLENGE_ENGINE.md) | Categories, challenges, attachments, hints, flags, static vs live delivery |
| [SUBMISSION_AND_FLAG_VALIDATION.md](modules/SUBMISSION_AND_FLAG_VALIDATION.md) | Submission pipeline, validation, attempts, rate limits |
| [SCORING_AND_FIRST_BLOOD.md](modules/SCORING_AND_FIRST_BLOOD.md) | Fixed and dynamic scoring, ledger, corrections, first blood |
| [LEADERBOARD.md](modules/LEADERBOARD.md) | Ranking, tie-breaking, live updates, final results |
| [TICKETS_AND_CHECK_IN.md](modules/TICKETS_AND_CHECK_IN.md) | QR tickets, validation states, single-use check-in |
| [ADMINISTRATION.md](modules/ADMINISTRATION.md) | Admin modules, workflows, role separation, audit |

### Security

| Document | Purpose |
|---|---|
| [SECURITY_ARCHITECTURE.md](security/SECURITY_ARCHITECTURE.md) | Security principles, controls, and where each control lives |
| [THREAT_MODEL.md](security/THREAT_MODEL.md) | Assets, actors, threats, mitigations |
| [ACCESS_CONTROL.md](security/ACCESS_CONTROL.md) | Authorisation model, object-level and function-level checks |
| [DATA_PROTECTION.md](security/DATA_PROTECTION.md) | Personal data, uploaded documents, retention, backups |
| [SECURITY_TESTING.md](security/SECURITY_TESTING.md) | Security test plan and required cases |

### Development

| Document | Purpose |
|---|---|
| [DEVELOPMENT_STANDARDS.md](development/DEVELOPMENT_STANDARDS.md) | Code quality rules and conventions |
| [TESTING_STRATEGY.md](development/TESTING_STRATEGY.md) | Test levels, required coverage, how to test concurrency |
| [GIT_WORKFLOW.md](development/GIT_WORKFLOW.md) | Branching, commit rules, forbidden operations |
| [PROJECT_STRUCTURE.md](development/PROJECT_STRUCTURE.md) | The planned repository layout (target, not current) |

### Planning

| Document | Purpose |
|---|---|
| [ROADMAP.md](planning/ROADMAP.md) | Milestones and outcomes |
| [IMPLEMENTATION_PHASES.md](planning/IMPLEMENTATION_PHASES.md) | Ordered phases with entry and exit criteria |
| [DECISION_REGISTER.md](planning/DECISION_REGISTER.md) | Every open and confirmed decision |
| [KNOWN_RISKS.md](planning/KNOWN_RISKS.md) | Risks, impact, mitigation, owner |

### References

| Document | Purpose |
|---|---|
| [TECHNICAL_REFERENCES.md](references/TECHNICAL_REFERENCES.md) | Official sources used to support the documentation |

## Maintenance rules

- Keep one fact in one document. Link instead of copying.
- If you change a rule, change it everywhere. Use the search terms listed in the [consistency checklist](README.md#consistency-checklist).
- Update the [decision register](planning/DECISION_REGISTER.md) when a decision is made or opened.
- Do not describe planned behaviour as implemented behaviour.

## Consistency checklist

Before you finish a documentation change, verify these terms agree across all files:

| Topic | Canonical value |
|---|---|
| User categories | `Competitor`, `Guest` (spectator), `Administrator` |
| Competition format | Individual. No teams. |
| Competitor quota | 5 per university, configurable |
| Guest quota | KIUT unlimited, other universities 10, configurable |
| API base | `/api/v1/` |
| Backend applications | `accounts`, `events`, `universities`, `registrations`, `challenges`, `submissions`, `scoring`, `leaderboard`, `administration`, `audit` |
| Password hashing | Argon2id |
| Authentication scheme | Session cookie (preferred, **pending approval**) |
| Scoring | Hybrid fixed and dynamic. Dynamic formula **pending**. |
| Competition states | `DRAFT`, `SCHEDULED`, `REGISTRATION_OPEN`, `REGISTRATION_CLOSED`, `ACTIVE`, `FROZEN`, `CLOSED`, `RESULTS_PUBLISHED`, `ARCHIVED` |
| Registration states | `DRAFT`, `SUBMITTED`, `SLOT_RESERVED`, `UNDER_REVIEW`, `APPROVED`, `REJECTED`, `CANCELLED`, `EXPIRED` |
| Ticket states | `ISSUED`, `VALID`, `CHECKED_IN`, `REVOKED`, `INVALID` |
