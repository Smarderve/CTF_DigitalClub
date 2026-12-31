# KIUT Cyber CTF

An independent Capture The Flag (CTF) competition platform for **KIUT Digital Club**.

KIUT Cyber CTF is a competition platform. KIUT Digital Club organises cybersecurity competitions with it. It is a separate product from the existing KIUT Digital Club website. It has its own codebase, backend, database, authentication, administration system and competition data. It has no code dependencies on the Digital Club website repository.

> **Project status: core competition platform implemented.**
> The repository contains a working Django + DRF backend and a React + TypeScript frontend for accounts, authentication, event management, university management, per-event quotas, registration applications, verification and approval, notifications, administrator MFA, static challenges, submissions, scoring, leaderboard, tickets, check-in, certificates, participant search and profile settings. Email delivery (verification and recovery emails) remains external and not configured; tickets and check-in do not depend on email verification.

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

## Lab and machine environments

Planned for a future phase. Static challenges are the only delivery model for the first release (D-09). No hosted challenge environment has been built or verified yet. When that area is built, working notes belong under [docs/labs/README.md](docs/labs/README.md).

## Main features (planned)

| Area | What it covers |
|---|---|
| Event registration | Event-specific accounts, competitor and guest registration, document upload, admin verification, approval or rejection |
| University allocations | Configurable competitor and guest quotas per university, automatic slot reservation, safe handling of simultaneous registrations |
| Competition lifecycle | Defined states from creation to published results, enforced by the backend |
| Challenge engine | Categories, challenges, attachments, free hints, flags, static delivery in the first release (live challenges deferred) |
| Submissions | Server-side flag validation, attempt recording, eligibility checks, rate limits |
| Scoring | Hybrid fixed and logarithmic dynamic scoring with frozen awards, score ledger, administrative corrections with audit trail |
| First blood | Accurate first-solver detection under concurrent correct submissions |
| Leaderboard | Rankings from trusted server data, tie-breaking rules, public and final standings |
| Spectator experience | A real guest dashboard with public metadata, never partial competitor data |
| Administration | Competition configuration, quotas, registrations, challenges, scoring, monitoring, announcements, audit logs |
| Tickets and check-in | Unique QR event tickets, backend validation, single-use venue check-in |
| Notifications and live updates | Authenticated Server-Sent Events for private notifications and live challenge activity; HTTP for history, read state and recovery |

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
| [docs/DEPLOYMENT_RENDER.md](docs/DEPLOYMENT_RENDER.md) | Render Free backend deployment and Vercel API routing |

**Key documents to read first:**

1. [Product overview](docs/product/PRODUCT_OVERVIEW.md)
2. [Requirements](docs/product/REQUIREMENTS.md)
3. [User roles and permissions](docs/product/USER_ROLES_AND_PERMISSIONS.md)
4. [Architecture baseline](docs/architecture/ARCHITECTURE_BASELINE.md) — the approved architecture and deferred items
5. [Owner decisions](docs/planning/OWNER_DECISIONS.md) and [decision register](docs/planning/DECISION_REGISTER.md) — accepted decisions D-01 to D-15 and the one open decision D-16.

## What is decided

**Accepted (2026-12-15):** the project owner approved all fifteen recommended decisions **D-01 to D-15**:

- **D-01** Custom Django CTF engine in the modular monolith; no CTFd.
- **D-02** Django server-side sessions with CSRF protection; MFA mandatory for every administrator.
- **D-03** Hybrid fixed and logarithmic dynamic scoring with frozen awards.
- **D-04** Ranking: total points → number of solves → earlier time the final total was reached.
- **D-05** Reduced registration fields (no college, department, year, programme or phone by default).
- **D-06** Free hints with configurable per-challenge access limits; no point deduction; guests refused.
- **D-07** 72-hour review window with automatic expiry and release rules; 48-hour audited extension.
- **D-08** Originally API polling for the first release; updated 2026-12-31 to authenticated SSE for notifications with HTTP history/actions and ASGI deployment. See [ADR-007](docs/decisions/ADR-007-REALTIME-UPDATES.md).
- **D-09** Static challenges only for the first event; live targets deferred.
- **D-10** Permission codes with eight role bundles; two-person approval for sensitive score adjustments.
- **D-11** Revoke-first ticket reissue; checked-in ticket correction needs Super Administrator authorization, reason, second approver and full audit.
- **D-12** Challenge attachments only for eligible competitors in `ACTIVE`/`FROZEN`; removed at `ARCHIVED`.
- **D-13** Public leaderboard shows display name and university; genuine public-listing opt-out.
- **D-14** Optional scoreboard freeze, default OFF; submissions and scoring continue during freeze.
- **D-15** Short document retention with the approved baseline periods.

**Confirmed:** product purpose, independence from the Digital Club website, the three user categories, individual competition, the registration-approval model, configurable university quotas with the 5/5/10 starting policy, backend authority, a versioned API, the ten Django applications, and a documentation-first start.

**Still open:** **D-16** — how a person without a university registers. See [docs/planning/DECISION_REGISTER.md](docs/planning/DECISION_REGISTER.md) §3. Do not invent a policy.

**Not yet done:** no application code exists; engineering prerequisites, deployment design and the Tanzanian privacy/data-protection legal review remain. See [docs/planning/IMPLEMENTATION_READINESS.md](docs/planning/IMPLEMENTATION_READINESS.md).

## Run the application locally

### Requirements

- Python 3.14 (Django 6.1)
- Node.js 20 or newer
- PostgreSQL 14 or newer (recommended), or SQLite for a quick local check

### 1. Backend installation

From the repository root:

```bash
python -m venv .venv
# Windows Git Bash:
source .venv/Scripts/activate
# Windows PowerShell:
# .venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate

pip install -r backend/requirements.txt
```

### 2. Database configuration

Create a PostgreSQL database and user, then copy the environment template:

```bash
cd backend
cp .env.example .env
```

Edit `backend/.env` and set `DJANGO_SECRET_KEY`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_HOST` and `POSTGRES_PORT`. Use a long random secret. Never commit `.env`.

For a quick local database without PostgreSQL, set `DB_ENGINE=sqlite` in `backend/.env`. PostgreSQL is the project database; SQLite is only a local convenience.

### 3. Migrations and initial data

```bash
cd backend
python manage.py migrate
python manage.py seed_universities
python manage.py seed_challenges --event kiut-cyber-competition
python manage.py create_superadmin --email admin@example.ac.tz --full-name "Platform Administrator"
```

`seed_challenges` needs the configured event to exist first. It creates the built-in static challenges (D-09); see [docs/modules/SEEDED_CHALLENGES.md](docs/modules/SEEDED_CHALLENGES.md) for the list, solutions and verification steps.

The command asks for the administrator password. The first administrator login requires TOTP MFA enrolment with an authenticator app. Recovery codes are shown once. With `--generate-password`, the generated temporary password must be changed on first login.

For local development only (SQLite with `DEBUG=true`), create or reset the documented bootstrap administrator:

```bash
cd backend
python manage.py bootstrap_local_admin --yes
```

This keeps the existing `admin` account record and history, sets username `admin` and password `admin` (stored as an Argon2 hash), sets the staff and superuser flags plus the Super Administrator role, clears stale MFA, and starts TOTP enrolment on the next login. Never use this weak credential outside local development; the command refuses non-SQLite and non-debug environments.

### 4. Run the backend

```bash
cd backend
python manage.py runserver 127.0.0.1:8000
```

Health check: `http://127.0.0.1:8000/api/v1/health/`

### 5. Run the frontend

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173`. Vite proxies `/api` to the backend at `127.0.0.1:8000`, so the browser uses same-site cookies and CSRF protection.

### 6. Scheduled reservation expiry and notifications

Reservations expire automatically 72 hours after submission, including when the applicant does not open the site. Scheduled challenge locks, competition reminders/end notices, scheduled announcements and reservation expiry run from management commands, never from notification GET requests. Run the commands with cron, systemd or Windows Task Scheduler:

```bash
cd backend
python manage.py process_registration_expiry
python manage.py process_scheduled_notifications
```

For example, cron entries:

```cron
*/5 * * * * cd /path/to/CTF_DigitalClub/backend && /path/to/CTF_DigitalClub/.venv/bin/python manage.py process_registration_expiry
* * * * * cd /path/to/CTF_DigitalClub/backend && /path/to/CTF_DigitalClub/.venv/bin/python manage.py process_scheduled_notifications
```

These commands use the configured database directly and do not need Redis or Celery. The expiry command releases stale reservations atomically, records audit entries and sends in-app expiry notifications/warnings. The notification command is idempotent and handles due announcements, challenge locks and competition reminders/end notices.

Notification delivery uses one authenticated SSE stream per application session. Run the local backend with `uvicorn config.asgi:application --host 127.0.0.1 --port 8000` when testing streaming; the default `runserver` remains usable for ordinary local API work. See [docs/modules/NOTIFICATIONS_AND_SSE.md](docs/modules/NOTIFICATIONS_AND_SSE.md).

### 7. Run the tests

```bash
cd backend
DJANGO_SETTINGS_MODULE=config.settings.test python manage.py test apps

cd ../frontend
npm test
npm run typecheck
npm run build
```

On Windows PowerShell, set the test settings with `$env:DJANGO_SETTINGS_MODULE="config.settings.test"` before the backend test command.

### Implemented API endpoints

All endpoints are under `/api/v1/`:

| Method | Path | Purpose |
|---|---|---|
| GET | `health/` | Service and database health |
| GET | `auth/session/` | Current session, or `401`; also sets the CSRF cookie |
| POST | `auth/register/` | Account registration for competitors or guests |
| GET | `events/`, `events/<slug>/` | Published events and event details |
| GET | `events/<slug>/availability/` | Registration availability for the signed-in user |
| POST | `registrations/` | Apply to an event; reserves a place atomically |
| GET | `me/registrations/`, `registrations/<id>/` | Own applications and application detail |
| POST | `registrations/<id>/cancel/` | Cancel an eligible application |
| GET | `notifications/` | Notification history and unread count |
| GET | `notifications/count/` | Dedicated unread count (used by controlled fallback) |
| GET | `notifications/stream/` | Authenticated SSE stream for notifications and live challenge activity |
| GET/PATCH | `notifications/settings/` | Read/update sound, popup and optional-category preferences |
| POST | `notifications/<id>/read/`, `notifications/read-all/` | Mark notifications as read |
| GET/POST | `admin/events/` | List events / create an event with `event.configure` |
| GET/PATCH | `admin/events/<id>/` | Event detail / edit event with `event.configure` |
| POST | `admin/events/<id>/transitions/` | Lifecycle transition with `event.transition` |
| GET | `admin/events/<id>/statistics/` | Event registration statistics |
| GET/PATCH | `admin/events/<id>/allocations/`, `admin/events/<id>/allocations/<university_id>/` | University quotas for an event |
| GET/POST | `admin/universities/` | List / create universities with `university.manage` |
| GET/PATCH | `admin/universities/<id>/` | University detail / edit and activation |
| GET | `admin/universities/<id>/statistics/` | University participation and registration statistics |
| GET | `admin/registrations/` | Filterable application queue with `registration.review` |
| GET | `admin/registrations/<id>/` | Application detail with verification and transition history |
| POST | `admin/registrations/<id>/verification/` | Record verification with `registration.review` |
| POST | `admin/registrations/<id>/decision/` | Approve or reject with `registration.decide` |
| POST | `admin/registrations/<id>/extend/` | One 48-hour extension with a reason |
| POST | `auth/login/` | Password login; administrators receive an MFA challenge |
| POST | `auth/mfa/enroll/` | Start administrator TOTP enrolment |
| POST | `auth/mfa/enroll/confirm/` | Confirm enrolment and create the session |
| POST | `auth/mfa/verify/` | Verify TOTP or a recovery code |
| POST | `auth/logout/` | End the server-side session |
| POST | `auth/password/change/` | Change password and invalidate other sessions |
| GET | `universities/` | Active universities for account registration and filters |
| GET | `admin/overview/` | Aggregate overview; any administrator with MFA |
| GET | `admin/audit/` | Audit log; requires `audit.read` |
| GET | `admin/roles/` | Role bundles and permission codes; requires `admin.manage` |
| POST | `admin/roles/assign/` | Grant a role or individual permission; Super Administrator only |
| POST | `admin/roles/revoke/` | Revoke a role or individual permission; Super Administrator only |

### Security notes for local use

- Keep `DJANGO_DEBUG=true` only on your machine.
- In production set `DJANGO_SETTINGS_MODULE=config.settings.production`, `DJANGO_SECURE_COOKIES=true`, a strong `DJANGO_SECRET_KEY`, real `DJANGO_ALLOWED_HOSTS`, and HTTPS.
- Session cookies are `HttpOnly` and `SameSite=Lax`. CSRF is enforced on every state-changing request, including login and registration.
- Do not put authentication tokens in `localStorage` or `sessionStorage`.

## Working on the repository

Read [AGENTS.md](AGENTS.md) before you change anything. It sets the repository boundary, the authority rules, the Git safety rules and the documentation-update rule.

Summary: implement against the accepted decisions, keep the backend authoritative, run the tests before committing, and **never push, deploy or publish** without explicit authorization from the project owner.

## License and ownership

KIUT Cyber CTF is developed for KIUT Digital Club. Licensing is not yet decided (see [KNOWN_RISKS.md](docs/planning/KNOWN_RISKS.md)).
