# Project Structure — KIUT Cyber CTF

The **target** repository layout for implementation. It does not exist yet. Do not create these directories until the corresponding phase begins.

---

## 1. Current state

```text
CTF_DigitalClub/
├── README.md
├── AGENTS.md
└── docs/
    ├── README.md
    ├── product/
    ├── architecture/
    ├── modules/
    ├── security/
    ├── development/
    ├── planning/
    └── references/
```

Documentation only. No application code, no dependencies, no build tooling.

## 2. Target state

```text
CTF_DigitalClub/
├── README.md
├── AGENTS.md
├── docs/                       # this documentation
├── backend/
│   ├── manage.py
│   ├── pyproject.toml
│   ├── config/
│   │   ├── settings/           # base.py, development.py, test.py, production.py
│   │   ├── urls.py
│   │   ├── asgi.py
│   │   └── wsgi.py
│   ├── apps/
│   │   ├── accounts/
│   │   ├── events/
│   │   ├── universities/
│   │   ├── registrations/
│   │   ├── challenges/
│   │   ├── submissions/
│   │   ├── scoring/
│   │   ├── leaderboard/
│   │   ├── administration/
│   │   └── audit/
│   ├── common/                 # shared primitives, error types, pagination, time
│   └── tests/                  # cross-app and end-to-end API tests
├── frontend/
│   ├── package.json
│   ├── tsconfig.json
│   ├── src/
│   │   ├── app/
│   │   ├── api/
│   │   ├── auth/
│   │   ├── features/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── lib/
│   │   ├── styles/
│   │   └── types/
│   └── tests/
├── scripts/                    # developer scripts, no secrets
└── .gitignore
```

The split into `backend/` and `frontend/` keeps the two deployables independent while they share one repository and one documentation set.

## 3. Folder responsibilities

### Backend

| Path | Responsibility |
|---|---|
| `config/` | Project wiring only: settings, root URL routing, ASGI/WSGI entry points. No business logic. |
| `apps/<name>/models.py` | Persistent state, constraints |
| `apps/<name>/services/` | Business rules; the only home for competition logic |
| `apps/<name>/serializers.py` | Input validation, role-specific output |
| `apps/<name>/permissions.py` | Function-level permission classes |
| `apps/<name>/views.py` | HTTP handling only |
| `apps/<name>/urls.py` | Routes for `/api/v1/` |
| `apps/<name>/tests/` | Application tests |
| `common/` | Values that genuinely have no owner: error envelope, pagination, time helpers |
| `tests/` | Journeys that cross application boundaries |

### Frontend

| Path | Responsibility |
|---|---|
| `app/` | Providers, router, layout shell, error boundary |
| `api/` | The only place that performs HTTP |
| `auth/` | Authentication state, guards, session handling |
| `features/` | One folder per domain; owns its components, hooks, API calls and types |
| `components/` | Shared, domain-agnostic components |
| `hooks/` | Shared hooks |
| `lib/` | Formatting, time, validation helpers |
| `styles/` | Theme tokens and global styles |
| `types/` | Shared API types |

## 4. Boundaries enforced by structure

| Boundary | How the structure enforces it |
|---|---|
| Backend applications do not import each other's views or urls | Services are the only cross-application entry point |
| The frontend cannot reach the database | It only has an HTTP client |
| Features do not import each other's internals | Feature folders expose a small public surface |
| Private files are not served by a static path | They live outside any public media directory |
| Tests are next to the code | A change without a neighbouring test is visible in review |

## 5. What must not be added

| Not now | Reason |
|---|---|
| Microservices or separate backend repos | Modular monolith is the chosen style |
| `docker-compose`, deployment manifests, CI pipelines | Hosting and deployment are not part of the current requirements |
| A second state-management library | One choice, made when needed |
| A CMS, a marketing site or a blog | Out of scope |
| Shared code with the Digital Club website | The products are independent |

## 6. Adding a new application

Before adding a Django application, confirm:

1. It owns data and rules that no existing application owns.
2. Its name is a noun that describes the domain.
3. Its boundaries are documented in [BACKEND_ARCHITECTURE.md](../architecture/BACKEND_ARCHITECTURE.md).
4. The decision register does not already decide against it.

Do not split an application because a file got long. Split it when the domain has genuinely changed.

## Related documents

- [Backend architecture](../architecture/BACKEND_ARCHITECTURE.md)
- [Frontend architecture](../architecture/FRONTEND_ARCHITECTURE.md)
- [Development standards](DEVELOPMENT_STANDARDS.md)
- [Implementation phases](../planning/IMPLEMENTATION_PHASES.md)
