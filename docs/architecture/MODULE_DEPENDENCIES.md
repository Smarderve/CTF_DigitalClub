# Module Dependencies — KIUT Cyber CTF

The dependency rules and the dependency graph of the ten Django applications. The rules prevent circular dependencies and hidden coupling. They are enforceable with an import linter in the implementation phase.

**Status:** proposed design. No code exists.

---

## 1. Dependency rules

| # | Rule |
|---|---|
| M1 | Dependencies point in one direction only. Application A may import a service or selector from B if B does not import from A. |
| M2 | A module may import another module's **service functions**, **selectors** (read functions) and **public domain types/exceptions**. |
| M3 | A module must never import another module's `views`, `urls`, `serializers`, `admin`, internal helpers or private modules. |
| M4 | A module must never read or write another module's models directly. Cross-module reads go through the owner's selectors; cross-module writes go through the owner's services. |
| M5 | A module never imports models just to compute a rule that the owner already exposes (for example, do not read `UniversityAllocation` to check capacity; call the `universities` service). |
| M6 | `audit` is a leaf: every module may call `audit.record()`, and `audit` imports only `accounts` (actor reference). |
| M7 | `accounts` is the identity leaf: it imports no domain module. |
| M8 | `administration` may depend on all domain modules, but no domain module may import `administration`. |
| M9 | `leaderboard` reads scoring data through `scoring` selectors; it never writes scoring models. `scoring` may call `leaderboard.refresh_entry()` to keep the projection current, so the write-time edge goes from `scoring` to `leaderboard` while the read edge is only through a narrowly defined selector interface. |
| M10 | Cycles are not removed with lazy imports, signals or string references. If a cycle appears, move the shared rule to the module that owns the data and expose a function. |

---

## 2. Dependency graph

Solid arrows mean "imports service/selectors from". Dotted arrows are deferred or optional interactions inside one transaction.

```mermaid
flowchart TD
    API[API / views layer] --> ADMINISTRATION
    API --> ACCOUNTS
    API --> EVENTS
    API --> UNIVERSITIES
    API --> REGISTRATIONS
    API --> CHALLENGES
    API --> SUBMISSIONS
    API --> SCORING
    API --> LEADERBOARD
    API --> AUDIT

    ADMINISTRATION --> REGISTRATIONS
    ADMINISTRATION --> EVENTS
    ADMINISTRATION --> CHALLENGES
    ADMINISTRATION --> SCORING
    ADMINISTRATION --> LEADERBOARD
    ADMINISTRATION --> UNIVERSITIES
    ADMINISTRATION --> ACCOUNTS
    ADMINISTRATION --> AUDIT

    SUBMISSIONS --> ACCOUNTS
    SUBMISSIONS --> REGISTRATIONS
    SUBMISSIONS --> EVENTS
    SUBMISSIONS --> CHALLENGES
    SUBMISSIONS --> SCORING
    SUBMISSIONS --> AUDIT

    REGISTRATIONS --> ACCOUNTS
    REGISTRATIONS --> EVENTS
    REGISTRATIONS --> UNIVERSITIES
    REGISTRATIONS --> AUDIT

    CHALLENGES --> EVENTS
    CHALLENGES --> SCORING
    CHALLENGES --> AUDIT

    SCORING --> EVENTS
    SCORING --> CHALLENGES
    SCORING -. refresh projection .-> LEADERBOARD
    SCORING --> AUDIT

    LEADERBOARD --> SCORING
    LEADERBOARD --> EVENTS
    LEADERBOARD --> REGISTRATIONS
    LEADERBOARD --> AUDIT

    UNIVERSITIES --> EVENTS
    UNIVERSITIES --> AUDIT

    EVENTS --> AUDIT

    ACCOUNTS --> AUDIT

    AUDIT --> ACCOUNTS
```

Reading the graph:

- The API layer (views/urls) is not a Django app and is not imported by any app.
- `accounts` and `audit` are the base of the graph. `audit` refers to `accounts` only to type its actor.
- `events` and `universities` depend on almost nothing. They are pure owners of configuration data.
- `submissions` is the orchestrator of the competition write path: it calls the rule owners; it does not own their rules.
- `scoring` may call `leaderboard.refresh_entry()` inside the submission transaction so the projection never lags a committed solve. `leaderboard` reads the ledger through `scoring` selectors. To keep this acyclic, `leaderboard` exposes only `refresh_entry()` and `recalculate_projection()` to `scoring`, and `scoring` exposes only read selectors (`get_total`, `get_ledger`) to `leaderboard`. Neither calls the other back.

### 2.1 Why the `scoring` ↔ `leaderboard` edge is safe

| Direction | Interface | Rule |
|---|---|---|
| `scoring` → `leaderboard` | `refresh_entry(user_id, event_id)`, `recalculate_projection(event_id)` | Write-side projection refresh only. Accepts an open transaction. |
| `leaderboard` → `scoring` | `get_total(user_id, event_id)`, `get_ledger(user_id, event_id)`, list selectors | Read-only. `leaderboard` never writes ledger data. |

If the team prefers a stricter acyclic graph, the optional alternative is to let `submissions` call `leaderboard.refresh_entry()` after `scoring.record_valid_solve()` in the same transaction. That moves the edge to `submissions → leaderboard`, which is acyclic already. Either form is acceptable; pick one and document it in the pull request. The first form is kept here because `adjust_score()` (called from the admin API, not from `submissions`) also needs the projection refreshed.

---

## 3. Module dependency table

### 3.1 Allowed dependencies

| Module | Imports from (service/selectors only) |
|---|---|
| `accounts` | `audit` |
| `events` | `audit` |
| `universities` | `audit`, `events` |
| `registrations` | `accounts`, `events`, `universities`, `audit` |
| `challenges` | `events`, `scoring` (hint cost), `audit` |
| `submissions` | `accounts`, `registrations`, `events`, `challenges`, `scoring`, `audit` |
| `scoring` | `events`, `challenges`, `leaderboard` (refresh only), `audit` |
| `leaderboard` | `scoring`, `events`, `registrations`, `audit` |
| `administration` | all domain modules |
| `audit` | `accounts` (type only) |

### 3.2 Forbidden dependencies (examples)

| Forbidden import | Why | Use instead |
|---|---|---|
| `registrations` reading `UniversityAllocation` models | Duplicates capacity logic | `universities.reserve_slot()`, `release_slot()`, `capacity_for()` |
| `submissions` reading `ChallengeFlag` or calling `compare()` | Bypasses the single flag-matching path | `challenges.match_flag()` |
| `submissions` writing `ScoreLedgerEntry` or `Solve` | Scoring owns all point movement and the solve record | `scoring.record_valid_solve()` |
| `challenges` writing `Solve` or `LeaderboardEntry` | Challenge access does not create solves | `submissions` / `scoring` |
| `leaderboard` writing `ScoreLedgerEntry` or `Solve` | Projection is read-only over scoring | `scoring` services |
| `events` importing `registrations` to ask "is this user approved?" | Event module does not own roles | `registrations.role_for_event()` called by the consumer |
| `accounts` importing `registrations` | Identity is independent of event registration | `registrations` checks accounts, not the reverse |
| Any module importing `administration` | `administration` is a top-level composition layer | call the domain service directly |
| Any module importing another module's `views`/`urls` | HTTP layer is not an API | call the service |
| `registration` and `accounts` both sending approval emails | Two copies of notification logic | one notification service in `registrations`, account functions stay pure |

---

## 4. Cross-module call patterns

### 4.1 Read a rule owned by another module

```text
# correct
if not registrations.role_for_event(user, event) == COMPETITOR:
    raise NotEligible()

# wrong: reading Registration directly to avoid an import
```

Read selectors return plain values or small DTOs, not ORM querysets from another app where practical, so the caller cannot accidentally mutate or lazy-load across the boundary.

### 4.2 Reserve capacity inside a registration transaction

```text
# registrations.submit_registration, inside transaction.atomic()
reserved = universities.reserve_slot(event, university, COMPETITOR)   # conditional update, same tx
if not reserved:
    return CapacityFull(...)
Registration.objects.create(...)                                       # owner: registrations
```

`universities.reserve_slot` must not open a nested commit or catch the transaction failure.

### 4.3 Award points on a correct flag

`Solve` is owned by `scoring` because it is the record that earns points and that first blood references. `submissions` owns only its own attempt log (`Submission`).

```text
# submissions.submit_flag, inside transaction.atomic()
result = scoring.record_valid_solve(actor=user, challenge=challenge, event=event, submitted_at=now)
#   inside scoring: INSERT Solve (unique challenge,user) -> ledger entry -> claim first blood
#   -> leaderboard.refresh_entry(user.id, event.id)   [called by scoring, same tx]
submissions.record_attempt(outcome=CORRECT, ...)          # owner: submissions
```

If the `Solve` unique constraint is violated by a concurrent duplicate, `record_valid_solve` raises `AlreadySolved`; the transaction rolls back and the attempt is recorded as `DUPLICATE`. See [DATABASE_ARCHITECTURE.md](../database/DATABASE_ARCHITECTURE.md) §3.7 for model ownership.

### 4.4 Event state check

Every module that needs "is the competition accepting submissions?" calls `events.accepts_submissions(event)`; it does not compare the state string itself.

---

## 5. Domain exceptions

Shared exception types live in a small `common/errors.py` module owned by no domain app. Domain apps may also define their own subclasses. The API error handler maps them. Modules may raise the shared types; they must not depend on another module's HTTP status constants.

| Exception | Raised by (examples) |
|---|---|
| `InvalidInput` | any service |
| `NotAuthenticated` | auth layer, services called without an actor |
| `PermissionDenied`, `NotEligible` | any service checking actor rights |
| `CapacityExhausted` | `universities` |
| `StateConflict` | `events`, `registrations`, `scoring`, `registrations` (check-in) |
| `AlreadySolved` | `scoring` / `submissions` (translated to the `ALREADY_SOLVED` response) |
| `TicketNotValid` | `registrations` |
| `RateLimited` | `submissions`, `accounts` |

---

## 6. Enforcement in the implementation phase

1. Add an import-linter configuration in the backend tooling that encodes the table in §3.1 (`contracts` with `forbidden`/`allowed` layers per app).
2. CI runs the linter with the test suite.
3. A circuit breaker: if a new cross-module import is needed, add the service/selector to the owner and update this document in the same change.
4. Code review checks that no model import crosses an app boundary.

The linter is a proposed implementation tool; it is not added in this documentation task.

---

## 7. Dependency-related test cases

| Test | Expectation |
|---|---|
| Import check | No app imports another app's models, views, urls or private modules |
| Capacity reservation | `registrations` tests prove it calls the atomic reservation path (test double or integration test with two concurrent transactions) |
| Flag matching | Only `challenges.match_flag()` reads `ChallengeFlag`; a test asserts the submission service uses it |
| Ledger writes | Only `scoring` services create `ScoreLedgerEntry` rows; a grep or test proves it |
| Projection rebuild | Rebuilding `LeaderboardEntry` from the ledger produces identical rows |
| Administration thinness | `administration` has no models of its own and no domain rule implementation |

---

## Related documents

- [Backend design](BACKEND_DESIGN.md)
- [Backend architecture](BACKEND_ARCHITECTURE.md)
- [Database architecture](../database/DATABASE_ARCHITECTURE.md)
- [ADR-001 Backend architecture](../decisions/ADR-001-BACKEND-ARCHITECTURE.md)
