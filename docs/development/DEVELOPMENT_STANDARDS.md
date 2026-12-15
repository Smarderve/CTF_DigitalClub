# Development Standards — KIUT Cyber CTF

How code in this project is written and reviewed. These rules exist because several different agents and developers will work on the same codebase.

---

## 1. General expectations

| # | Standard |
|---|---|
| D1 | Code is written to be read. Clear names beat clever tricks. |
| D2 | One responsibility per module, class and function. |
| D3 | A business rule appears once. If it is needed in two places, it moves to one place and both call it. |
| D4 | No dead code, no commented-out blocks, no "temporary" hacks left behind. |
| D5 | No unnecessary abstraction. A helper with one caller is usually not a helper. |
| D6 | Type safety where the language supports it: TypeScript strict mode, Python type hints on service functions. |
| D7 | Dependencies are added deliberately and pinned. Prefer the standard library and the framework. |
| D8 | Secrets come from the environment. Never from source. |
| D9 | Documentation is updated in the same change as the behaviour. |

## 2. Backend standards (Django / DRF)

| Area | Rule |
|---|---|
| Layering | View → serializer → service → model. Views contain HTTP only; serializers validate shape; services contain rules. |
| Naming | Modules and functions use verbs for actions (`submit_flag`, `reserve_slot`), nouns for queries (`get_leaderboard`). |
| Services | Accept an explicit `actor`. Raise typed domain exceptions. Own their transaction. |
| Models | Hold constraints and small invariants. No business workflows in `save()`. |
| Serializers | Explicit writable field allow-lists. One serialiser per role where output differs. No `__all__` with `fields = "__all__"`. |
| Queries | Avoid N+1 queries on list endpoints. Use `select_related` / `prefetch_related`. |
| Migrations | Reviewed, named descriptively, never edited after being applied on a shared database. |
| Settings | Split by environment. No environment-specific value in code. |
| Time | Timezone-aware, UTC in the database. |
| Errors | Typed exceptions mapped to stable API codes in one place. |
| Logging | Structured, no sensitive values. |

### Forbidden patterns

| Pattern | Why |
|---|---|
| `fields = "__all__"` on a model containing private fields | Leaks by default |
| `AllowAny` as a project default | Every new endpoint is open |
| Reading `request.user` inside a service | Untestable, easy to bypass |
| `try/except: pass` around a permission check | Fail-open |
| `Model.objects.update()` for a counter that another request also changes | Lost update |
| Storing a flag in a log, error or audit entry | Secret leakage |
| Raw SQL string interpolation | Injection |

## 3. Frontend standards (React / TypeScript)

| Area | Rule |
|---|---|
| Types | Strict TypeScript. API types live next to the API module. No `any` without a comment explaining why. |
| Components | Small and focused. Container logic in hooks, presentation in components. |
| Feature folders | A feature owns its components, hooks, API calls and types. No cross-feature internal imports. |
| API layer | All HTTP through the client. Components never call `fetch`. |
| State | Server state is fetched and cached; local UI state is local. No global store until a concrete need appears. |
| Errors | Every request path has a handled error branch with a user-facing message. |
| Forms | Validate on the client for usability, and rely on the server response for correctness. |
| Accessibility | Labels, focus states, keyboard operation, no colour-only signals. |
| Styling | One approach across the codebase, decided before the first component. |
| Secrets | None. No flag, no formula, no privileged value in the bundle. |

## 4. Naming conventions

| Thing | Convention | Example |
|---|---|---|
| Python module | snake_case | `registration_service.py` |
| Python class | PascalCase | `CapacityExhausted` |
| API path segment | kebab-case, plural noun | `/api/v1/registration-decisions/` |
| API error code | UPPER_SNAKE | `CAPACITY_EXHAUSTED` |
| TypeScript component | PascalCase file and export | `ChallengeCard.tsx` |
| TypeScript hook | `use` prefix | `useLeaderboard.ts` |
| Database table | snake_case, plural | `score_ledger_entries` |
| Permission code | `area.action` | `scoring.adjust` |
| Event state | UPPER_SNAKE | `REGISTRATION_OPEN` |
| Branch | `type/short-description` | `docs/api-architecture` |

## 5. Commit-sized changes

- One change addresses one thing. A documentation change and a feature change are separate commits.
- A change that touches authorisation must include its tests.
- A change that changes a rule must update the document that states the rule.

## 6. Reviews

Before a change is considered complete, the author checks:

1. Does the change match the requirement ID it claims?
2. Is any rule duplicated?
3. Does every new endpoint have an explicit permission class and a state guard?
4. Are the tests meaningful, or do they only test the happy path?
5. Does the diff touch only intended files?
6. Is the documentation still true?

## 7. Definition of done

A feature is done when:

- It matches the requirement and the documented behaviour.
- It has tests, including refusal cases for security-sensitive behaviour.
- It handles loading, empty and error states in the UI (if it has UI).
- It is documented, or the existing documentation remains accurate.
- It contains no secrets and no debug code.
- It passes the project's check (build or typecheck, plus the relevant tests).

## 8. Anti-patterns to watch for in this project specifically

| Anti-pattern | Why it is dangerous here |
|---|---|
| Computing scores or ranks in the frontend | Destroys trust in the result |
| Duplicating the quota rule in the form and in the server | The two drift; overselling or false rejections |
| Treating the UI as the access control for guests | Guests can call the API directly |
| Storing the flag in the challenge row and serialising the challenge | One careless serializer exposes every flag |
| Editing a ledger entry to fix a score | Removes the audit trail |
| Deleting a registration to free a seat | Loses history; use a status transition |
| Adding Redis "for speed" with no measurement | New failure mode with no proven benefit |
| Adding a field to the guest serializer "for convenience" | Breaks the guest boundary silently |

## Related documents

- [Testing strategy](TESTING_STRATEGY.md)
- [Git workflow](GIT_WORKFLOW.md)
- [Project structure](PROJECT_STRUCTURE.md)
- [Backend architecture](../architecture/BACKEND_ARCHITECTURE.md)
- [Frontend architecture](../architecture/FRONTEND_ARCHITECTURE.md)
