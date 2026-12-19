# Module Dependencies — KIUT Cyber CTF

The dependency rules and the dependency graph of the ten Django applications. The graph is acyclic. The rules are enforceable with an import linter in the implementation phase.

**Status:** approved design reflecting decisions D-01 to D-15 (accepted 2026-12-15), reviewed in Task 03. The circular edges found in the Task 02 draft have been removed (see [ARCHITECTURE_REVIEW.md](../planning/ARCHITECTURE_REVIEW.md) F-01, F-02, F-03). No code exists.

---

## 1. Dependency rules

| # | Rule |
|---|---|
| M1 | Dependencies point in one direction only. Application A may import a service or selector from B only if B does not import from A. |
| M2 | A module may import another module's **service functions**, **selectors** (read functions) and **public domain types/exceptions**. |
| M3 | A module must never import another module's `views`, `urls`, `serializers`, `admin`, internal helpers or private modules. |
| M4 | A module must never read or write another module's models directly. Cross-module reads go through the owner's selectors; cross-module writes go through the owner's services. |
| M5 | A module never imports models just to compute a rule that the owner already exposes (for example, do not read `UniversityAllocation` to check capacity; call the `universities` service). |
| M6 | `audit` is a leaf: every module may call `audit.record()`, and `audit` imports **no** domain module. The actor is passed as a plain reference (`actor_id` integer, `actor_role` text), not as an `accounts` model or service. |
| M7 | `accounts` is an identity leaf: it imports no domain module except `audit`. |
| M8 | `administration` may depend on all domain modules, but no domain module may import `administration`. |
| M9 | `leaderboard` reads scoring data through `scoring` selectors; it never writes scoring models. `scoring` must **not** import `leaderboard` or `challenges`: it receives a plain `ChallengeScoringInfo` value object and `challenge_id` from its caller. |
| M10 | Cycles are not removed with lazy imports, signals or string references. If a cycle appears, move the shared rule or the orchestration to the module that owns the data or to the caller above both. |
| M11 | A ledger change and the leaderboard projection refresh happen in the **same transaction**, and the caller that owns the transaction performs both calls (see §4.5). |
| M12 | Database foreign keys between tables owned by different applications (for example `solves.challenge_id → challenges.id`) are schema relationships, not Python imports. A model may store another app's id with a database FK without importing its Python code; it still must not use the imported model to read or write that table. |

---

## 2. Dependency graph

Solid arrows mean "imports service/selectors from". The graph has no cycle.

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
    SUBMISSIONS --> LEADERBOARD
    SUBMISSIONS --> AUDIT

    REGISTRATIONS --> ACCOUNTS
    REGISTRATIONS --> EVENTS
    REGISTRATIONS --> UNIVERSITIES
    REGISTRATIONS --> AUDIT

    CHALLENGES --> EVENTS
    CHALLENGES --> SCORING
    CHALLENGES --> LEADERBOARD
    CHALLENGES --> AUDIT

    LEADERBOARD --> SCORING
    LEADERBOARD --> EVENTS
    LEADERBOARD --> REGISTRATIONS
    LEADERBOARD --> AUDIT

    SCORING --> EVENTS
    SCORING --> AUDIT

    UNIVERSITIES --> AUDIT

    EVENTS --> AUDIT

    ACCOUNTS --> AUDIT

    AUDIT
```

Reading the graph:

- The API layer (views/urls) is not a Django app and is not imported by any app.
- `audit` is the bottom leaf. `accounts` and `events` depend only on `audit`.
- `scoring` is a lower-level domain: it needs `events` (state check for adjustments) and `audit`, and **nothing else**. It receives challenge scoring data as a value object.
- `leaderboard` sits above `scoring`: it reads the ledger and solves through `scoring` selectors.
- `submissions` is the orchestrator of the competition write path: it calls the rule owners (`challenges.match_flag`, `scoring.record_valid_solve`, `leaderboard.refresh_entry`) in one transaction.
- `challenges` does **not** call `scoring` in the first release: hints are free and create no ledger entry (D-06). The hint-cost path is disabled.
- `administration` is a top-level composition layer; no domain module imports it.

### 2.1 Why the projection refresh is not a dependency of `scoring`

The Task 02 draft had `scoring.record_valid_solve()` call `leaderboard.refresh_entry()` and `scoring.adjust_score()` call it too. That created a cycle: `leaderboard` reads from `scoring`, while `scoring` imported `leaderboard`. The resolved rule is:

| Operation | Caller that owns the transaction | Calls in order, same transaction |
|---|---|---|
| Valid flag submission | `submissions` | `challenges.match_flag()` → `scoring.record_valid_solve()` → `leaderboard.refresh_entry(user, event)` → record attempt |
| Score adjustment | `administration` adjustment workflow (after `scoring.adjust_score` permission checks) | `scoring.adjust_score()` → `leaderboard.refresh_entry(user, event)` |
| Hint access (first release) | `challenges.access_hint` | No ledger and no leaderboard call: free hints create no `HINT` entry (D-06) |

`scoring` never imports `leaderboard`. `leaderboard.refresh_entry()` accepts an open transaction and must not commit. Every ledger-changing path listed above is the complete list; a new ledger mutation requires adding its caller to this table and to [DATA_INTEGRITY_RULES.md](../database/DATA_INTEGRITY_RULES.md).

---

## 3. Module dependency table

### 3.1 Allowed dependencies

| Module | Imports from (service/selectors only) |
|---|---|
| `accounts` | `audit` |
| `events` | `audit` |
| `universities` | `audit` |
| `registrations` | `accounts`, `events`, `universities`, `audit` |
| `challenges` | `events`, `audit` (hint-cost path to `scoring`/`leaderboard` is disabled in the first release, D-06) |
| `submissions` | `accounts`, `registrations`, `events`, `challenges`, `scoring`, `leaderboard`, `audit` |
| `scoring` | `events`, `audit` |
| `leaderboard` | `scoring`, `events`, `registrations`, `audit` |
| `administration` | all domain modules |
| `audit` | none |

### 3.2 Forbidden dependencies (examples)

| Forbidden import | Why | Use instead |
|---|---|---|
| `registrations` reading `UniversityAllocation` models | Duplicates capacity logic | `universities.reserve_slot()`, `release_slot()`, `capacity_for()` |
| `submissions` reading `ChallengeFlag` or calling `compare()` | Bypasses the single flag-matching path | `challenges.match_flag()` |
| `submissions` writing `ScoreLedgerEntry` or `Solve` | Scoring owns all point movement and the solve record | `scoring.record_valid_solve()` |
| `scoring` importing `challenges` | Circular: challenges call scoring for hint cost | Pass `ChallengeScoringInfo` (base points, minimum, mode, strategy key, params, solve count) and `challenge_id` as arguments |
| `scoring` importing `leaderboard` | Circular: leaderboard reads scoring | Caller calls `leaderboard.refresh_entry()` in the same transaction |
| `challenges` writing `Solve` or `ScoreLedgerEntry` | Challenge access does not award points, and free hints create no ledger entry (D-06) | `scoring.record_valid_solve()` and `scoring.adjust_score()` own all point movement |
| `leaderboard` writing `ScoreLedgerEntry` or `Solve` | Projection is read-only over scoring | `scoring` services |
| `events` importing `registrations` to ask "is this user approved?" | Event module does not own roles | consumer calls `registrations.role_for_event()` |
| `accounts` importing `registrations` | Identity is independent of event registration | `registrations` calls `accounts` services |
| `universities` importing `events` | Allocation arithmetic does not depend on event state | `registrations` checks the registration window; `universities` owns capacity only |
| `audit` importing `accounts` or any domain app | Circular: every app writes audit | `audit.record(actor_id, actor_role, ...)` takes primitives |
| Any module importing `administration` | `administration` is a top-level composition layer | call the domain service directly |
| Any module importing another module's `views`/`urls` | HTTP layer is not an API | call the service |

---

## 4. Cross-module call patterns

### 4.1 Read a rule owned by another module

```text
# correct
if registrations.role_for_event(user, event) != COMPETITOR:
    raise NotEligible()

# wrong: reading Registration directly to avoid an import
```

Read selectors return plain values or small DTOs, not ORM querysets from another app where practical, so the caller cannot accidentally mutate or lazy-load across the boundary.

### 4.2 Reserve capacity inside a registration transaction

```text
# registrations.submit_registration, inside transaction.atomic()
reserved = universities.reserve_slot(event_id, university_id, COMPETITOR)  # conditional update, same tx
if not reserved:
    return CapacityFull(...)
Registration.objects.create(...)                                          # owner: registrations
```

`universities.reserve_slot` must not open a nested commit or catch the transaction failure.

### 4.3 Award points on a correct flag

`Solve` is owned by `scoring` because it is the record that earns points and that first blood references. `submissions` owns only its own attempt log (`Submission`).

```text
# submissions.submit_flag, inside transaction.atomic()
info = challenges.scoring_info(challenge_id)       # ChallengeScoringInfo value object
# optionally: challenges.lock_for_submission(challenge_id)  # row lock via the owner, same tx
result = scoring.record_valid_solve(
    actor=user, challenge_id=challenge.id, event_id=event.id,
    scoring_info=info, submitted_at=now,
)
leaderboard.refresh_entry(user.id, event.id)       # same tx, called by submissions
submissions.record_attempt(outcome=CORRECT, ...)   # owner: submissions
```

`scoring.record_valid_solve` creates the `Solve` row (unique `(challenge_id, user_id)`), writes the ledger entry and claims first blood with a conditional insert or update inside the transaction. First blood is guaranteed by the unique/partial-unique constraints; the optional challenge row lock is taken by `submissions` through the `challenges` service before the write, never inside `scoring`.

If the `Solve` unique constraint is violated by a concurrent duplicate, `record_valid_solve` raises `AlreadySolved`; the transaction rolls back and the attempt is recorded as `DUPLICATE`. See [DATABASE_ARCHITECTURE.md](../database/DATABASE_ARCHITECTURE.md) §3.7 for model ownership.

### 4.4 Event state check

Every module that needs "is the competition accepting submissions?" calls `events.accepts_submissions(event_id)`; it does not compare the state string itself.

### 4.5 Ledger and projection rule

Any mutation of `score_ledger_entries` must, in the same transaction, refresh the affected `leaderboard_entries` row. The callers in §2.1 are the only places allowed to mutate the ledger. A test asserts that no other service writes `ScoreLedgerEntry` (import linter plus a grep/test).

---

## 5. Domain exceptions

Shared exception types live in a small `common/errors.py` module owned by no domain app. Domain apps may also define their own subclasses. The API error handler maps them. Modules may raise the shared types; they must not depend on another module's HTTP status constants.

| Exception | Raised by (examples) |
|---|---|
| `InvalidInput` | any service |
| `NotAuthenticated` | auth layer, services called without an actor |
| `PermissionDenied`, `NotEligible` | any service checking actor rights |
| `CapacityExhausted` | `universities` |
| `StateConflict` | `events`, `registrations`, `scoring`, check-in |
| `AlreadySolved` | `scoring` (translated to the `ALREADY_SOLVED` response) |
| `TicketNotValid` | `registrations` |
| `RateLimited` | `submissions`, `accounts` |

---

## 6. Enforcement in the implementation phase

1. Add an import-linter configuration in the backend tooling that encodes the table in §3.1 (`contracts` with `forbidden`/`allowed` layers per app).
2. CI runs the linter with the test suite.
3. Circuit breaker: if a new cross-module import is needed, add the service/selector to the owner or move the orchestration to the caller, and update this document in the same change.
4. Code review checks that no model import crosses an app boundary.

The linter is a proposed implementation tool; it is not added in this documentation task.

---

## 7. Dependency-related test cases

| Test | Expectation |
|---|---|
| Import check | No app imports another app's models, views, urls or private modules; the graph is acyclic |
| Capacity reservation | `registrations` tests prove it calls the atomic reservation path (two concurrent transactions) |
| Flag matching | Only `challenges.match_flag()` reads `ChallengeFlag`; the submission service uses it |
| Ledger writes | Only `scoring` services create `ScoreLedgerEntry` rows; every ledger mutation is followed by `leaderboard.refresh_entry()` in the same transaction |
| Projection rebuild | Rebuilding `LeaderboardEntry` from the ledger produces identical rows |
| Administration thinness | `administration` has no models of its own and no domain rule implementation |
| Audit leaf | `audit` imports no domain module |

---

## Related documents

- [Backend design](BACKEND_DESIGN.md)
- [Backend architecture](BACKEND_ARCHITECTURE.md)
- [Architecture review](../planning/ARCHITECTURE_REVIEW.md) — findings F-01 to F-03 and fixes
- [Database architecture](../database/DATABASE_ARCHITECTURE.md)
- [ADR-001 Backend architecture](../decisions/ADR-001-BACKEND-ARCHITECTURE.md)
