# AGENTS.md — Instructions for coding agents

This file is the entry contract for any coding agent (human or automated) that works in this repository. Follow it together with the detailed documentation it links to.

---

## 1. Project identity

**KIUT Cyber CTF** is an independent Capture The Flag competition platform for KIUT Digital Club. It runs real competitions: online play through the platform, with competitors physically present at the venue, guests following live, and administrators operating the event.

## 2. Repository boundary

- This repository (https://github.com/Smarderve/CTF_DigitalClub) is the home of the whole project: frontend, backend, documentation and tests.
- The existing **KIUT Digital Club website** is a different product with a different repository. Do not read from it, copy code from it, import its modules, share its database, reuse its authentication, or depend on it in any way.
- Do not modify files outside this repository. Do not add external services that the project has not chosen (see [docs/planning/DECISION_REGISTER.md](docs/planning/DECISION_REGISTER.md)).

## 3. Current status

The project is at the **documentation and foundation stage**. There is no application code. Decisions **D-01 to D-15** are approved and recorded in [docs/planning/DECISION_REGISTER.md](docs/planning/DECISION_REGISTER.md); the only open decision is **D-16** (registration without a university). Unless the user explicitly asks for implementation:

- Do not scaffold the React app or the Django project.
- Do not install dependencies.
- Do not create models, migrations, endpoints, fixtures or placeholder application folders.
- Do not add CI, containers, hosting or deployment configuration.

## 4. Technology direction

| Layer | Choice |
|---|---|
| Frontend | React + TypeScript (standalone SPA) |
| Backend | Python + Django + Django REST Framework, modular monolith |
| Database | PostgreSQL |
| Cache / jobs | Redis and Celery only when a concrete need is documented |

Do not introduce a second framework, a microservice, a GraphQL layer, a state-management library or an ORM alternative without an approved decision in the decision register.

**Accepted architecture rules (D-01 to D-15) you must not weaken:**

- Custom Django CTF engine only; no CTFd or external CTF engine (D-01).
- Django server-side sessions with CSRF protection; no JWT or auth secrets in browser JavaScript; MFA mandatory for every administrator (D-02).
- Fixed and logarithmic dynamic scoring with frozen awards; exceptional retroactive changes only as audited `RULE_REVALUATION` entries (D-03).
- Ranking: total points → number of solves → earlier time the final total was reached; no other tie-break (D-04).
- Registration fields: competitor — full name, email, password, university, student ID/registration number, consent; guest — full name, email, password, university, consent. No college/faculty, department, year of study, programme or phone by default; identity document only when the event requires it (D-05).
- Hints are free, with configurable per-challenge access limits; guests refused; no point deduction or hint ledger entry in the first release (D-06).
- Registration review window is 72 hours with automatic expiry and release; 48-hour audited extension; atomic allocation and release (D-07).
- Authenticated SSE for real-time notification delivery; HTTP for history, read state, preferences and recovery; scheduled processing via management command (D-08, updated 2026-12-31).
- Static challenges only in the first release; no live targets or challenge infrastructure (D-09).
- Permission codes are the enforcement unit; eight role bundles; only Super Administrators grant or revoke roles; `audit.read` only for Super Administrator and Auditor; MFA for all administrators; second approval for adjustments over 10% of the current leader's score and after publication (D-10).
- Ticket reissue is revoke-first with `replacement_of_id`; checked-in ticket correction needs Super Administrator authorization, reason, second approver and full audit (D-11).
- Original challenge attachments only for eligible competitors in `ACTIVE`/`FROZEN`; removed at `ARCHIVED`; sanitized exports only (D-12).
- Public leaderboard uses display name and university with genuine public-listing opt-out; public ranks over listed competitors only (D-13).
- Scoreboard freeze is optional per event, default OFF; hides live board/feed from competitors and guests but never stops submissions or scoring (D-14).
- Retention: documents 14 days after the event unless a dispute is open; registration identity data event + 1 year then anonymize; submission attempts and check-in records event + 90 days; audit logs event + 1 year minimum; truncated IP/security logs 30 days; results/ledger retained with identifiers anonymized when no longer needed (D-15).

## 5. Architecture principles

1. **The backend is authoritative.** Identity, role, competition state, eligibility, flag correctness, points, rank and first blood are decided on the server.
2. **Never trust client input** for `points`, `score`, `rank`, `user_id`, `solved`, `first_blood`, `is_admin`, submission timestamps or challenge availability. Reject or ignore such fields.
3. **Modular monolith.** Each Django application has one responsibility and a clear boundary. Business logic lives in services, not in views, serializers or models' `save()` overrides.
4. **One source of truth per rule.** University quotas, scoring rules and competition states are stored as data and evaluated in one place. Never duplicate a rule in the frontend.
5. **Atomic where it matters.** Flag validation, solve creation, score ledger entry and first-blood assignment happen in one database transaction.
6. **History is immutable.** Score corrections add ledger entries with an actor and a reason. Never overwrite or delete historical scoring records.
7. **Secrets stay on the server.** Flags, expected answers and identification documents are never sent to a client that is not authorised to receive them.

## 6. Documentation you must read before changing a feature

Read the documents that cover your change. Do not start from code alone.

| If you change... | Read first |
|---|---|
| Anything | [docs/product/REQUIREMENTS.md](docs/product/REQUIREMENTS.md), [docs/security/SECURITY_ARCHITECTURE.md](docs/security/SECURITY_ARCHITECTURE.md) |
| Roles or API access | [docs/product/USER_ROLES_AND_PERMISSIONS.md](docs/product/USER_ROLES_AND_PERMISSIONS.md), [docs/security/ACCESS_CONTROL.md](docs/security/ACCESS_CONTROL.md) |
| Registration, quotas, approval | [docs/modules/REGISTRATION_AND_VERIFICATION.md](docs/modules/REGISTRATION_AND_VERIFICATION.md), [docs/modules/UNIVERSITY_ALLOCATIONS.md](docs/modules/UNIVERSITY_ALLOCATIONS.md) |
| Competition states | [docs/product/COMPETITION_LIFECYCLE.md](docs/product/COMPETITION_LIFECYCLE.md) |
| Challenges, flags, submissions | [docs/modules/CHALLENGE_ENGINE.md](docs/modules/CHALLENGE_ENGINE.md), [docs/modules/SUBMISSION_AND_FLAG_VALIDATION.md](docs/modules/SUBMISSION_AND_FLAG_VALIDATION.md) |
| Scoring or leaderboard | [docs/modules/SCORING_AND_FIRST_BLOOD.md](docs/modules/SCORING_AND_FIRST_BLOOD.md), [docs/modules/LEADERBOARD.md](docs/modules/LEADERBOARD.md) |
| Tickets or check-in | [docs/modules/TICKETS_AND_CHECK_IN.md](docs/modules/TICKETS_AND_CHECK_IN.md) |
| Admin features | [docs/modules/ADMINISTRATION.md](docs/modules/ADMINISTRATION.md) |
| API shape | [docs/architecture/API_ARCHITECTURE.md](docs/architecture/API_ARCHITECTURE.md), [docs/api/API_SPECIFICATION.md](docs/api/API_SPECIFICATION.md), [docs/api/API_PERMISSIONS.md](docs/api/API_PERMISSIONS.md), [docs/api/API_ERROR_CONVENTIONS.md](docs/api/API_ERROR_CONVENTIONS.md) |
| Backend module design | [docs/architecture/BACKEND_DESIGN.md](docs/architecture/BACKEND_DESIGN.md), [docs/architecture/MODULE_DEPENDENCIES.md](docs/architecture/MODULE_DEPENDENCIES.md) |
| Frontend design | [docs/architecture/FRONTEND_DESIGN.md](docs/architecture/FRONTEND_DESIGN.md) |
| Data model | [docs/architecture/DATABASE_DESIGN.md](docs/architecture/DATABASE_DESIGN.md), [docs/database/DATABASE_ARCHITECTURE.md](docs/database/DATABASE_ARCHITECTURE.md), [docs/database/DATA_INTEGRITY_RULES.md](docs/database/DATA_INTEGRITY_RULES.md), [docs/database/DATA_DICTIONARY.md](docs/database/DATA_DICTIONARY.md) |
| Authentication or authorization mechanism | [docs/security/AUTHENTICATION_DESIGN.md](docs/security/AUTHENTICATION_DESIGN.md), [docs/security/AUTHORIZATION_DESIGN.md](docs/security/AUTHORIZATION_DESIGN.md), [docs/security/SECURITY_BOUNDARIES.md](docs/security/SECURITY_BOUNDARIES.md) |
| Start technical work — what is confirmed versus pending | [docs/architecture/ARCHITECTURE_BASELINE.md](docs/architecture/ARCHITECTURE_BASELINE.md) |
| An owner decision that is still open | [docs/planning/OWNER_DECISIONS.md](docs/planning/OWNER_DECISIONS.md), [docs/planning/DECISION_REGISTER.md](docs/planning/DECISION_REGISTER.md) |
| A design decision or change to one | [docs/decisions/](docs/decisions/) (ADRs) and [docs/planning/DECISION_REGISTER.md](docs/planning/DECISION_REGISTER.md) |
| Tests | [docs/development/TESTING_STRATEGY.md](docs/development/TESTING_STRATEGY.md) |

## 7. Role and permission boundaries (short form)

- **Competitor:** may see challenge descriptions, hints, attachments, own submissions, own score, and submit flags for themselves only. May not see other competitors' private data, and may not affect any score or solve record directly.
- **Guest:** may see public challenge metadata (name, category, difficulty, points where public, solve counts), the leaderboard, public solve activity, first blood and announcements. **May not** retrieve challenge descriptions, hints, attachments, secret flags, other competitors' private information, or use submission endpoints. Enforce this on the backend, not by hiding UI.
- **Administrator:** operates the event through separated permissions. Never assume full access. Every privileged action is authorised server-side and written to the audit log.

Full matrix: [docs/product/USER_ROLES_AND_PERMISSIONS.md](docs/product/USER_ROLES_AND_PERMISSIONS.md).

## 8. Coding standards

- Follow [docs/development/DEVELOPMENT_STANDARDS.md](docs/development/DEVELOPMENT_STANDARDS.md).
- Clear module boundaries, consistent naming, type safety where the language allows it.
- No duplicated business logic between frontend and backend, and no duplicated rule inside the backend.
- Validate input at the boundary with explicit serializers or forms. Never bind request data directly to model fields.
- Return filtered API output. Do not serialise a model and rely on the client to ignore fields.
- No unnecessary abstractions. Prefer a direct function over a framework of one user.
- No secrets, flags, credentials or personal data in logs, tests fixtures or committed files.

## 9. Testing requirements

- Security-sensitive behaviour is not complete without tests: authentication, permissions, guest isolation, flag validation, scoring, duplicate solves, concurrency, quota enforcement, file access, check-in.
- Write tests for the rule you changed, and keep existing tests passing.
- Run the smallest check that covers your change before you commit.
- See [docs/development/TESTING_STRATEGY.md](docs/development/TESTING_STRATEGY.md).

## 10. Git safety rules

1. Inspect `git status` before you modify files.
2. Inspect the current branch, recent commits and repository structure.
3. Read the relevant documentation before implementation.
4. Preserve existing user changes. Never discard or overwrite work you did not create.
5. Avoid destructive commands: no `git reset --hard`, `git checkout -- .`, `git clean -fd`, `git rebase` of shared history, or force pushes.
6. Never run `git add -A` or `git add .` blindly.
7. Review the diff before staging.
8. Stage only the files that belong to the change.
9. Run the appropriate verification before committing.
10. Commit only completed and verified work.
11. Report the commit hash and a summary of changed files.

**Never push to GitHub, deploy or publish anything unless the user explicitly authorises it.** An authorization covers the exact action requested, not future ones.

## 11. Keep the documentation true

Documentation is the project's source of truth. When an implementation decision changes, is confirmed, or is newly discovered:

1. Update the affected document in the same change as the code.
2. If you confirm an open decision (currently D-16), update [docs/planning/DECISION_REGISTER.md](docs/planning/DECISION_REGISTER.md) and [docs/planning/OWNER_DECISIONS.md](docs/planning/OWNER_DECISIONS.md): set the status to `ACCEPTED`, add the date and the deciding owner, and copy the result into the affected documents.
3. If you add a new open question, add it to the decision register with a new `D-xx` ID.
4. Never mark a recommendation as a confirmed requirement. Never describe an unimplemented feature as done.
5. Write or update an ADR in [docs/decisions/](docs/decisions/) when you make or change a technical decision. Only the project owner can approve a new or changed ADR. Do not reverse an accepted decision (D-01 to D-15) without the owner's approval.
6. Keep the rule owners intact: `scoring` owns `Solve`, the ledger and first blood; `submissions` owns only the attempt log and calls `scoring.record_valid_solve()`, then `leaderboard.refresh_entry()` in the same transaction. `scoring` imports neither `leaderboard` nor `challenges`; `audit` imports no domain app. Do not add rules to views, serialisers or signals. Any new ledger-mutating path must be added to the closed list in [MODULE_DEPENDENCIES.md](docs/architecture/MODULE_DEPENDENCIES.md) §2.1.

## 12. Reporting

When you finish a change, report: what you changed, what you verified and how, what you could not verify, any decision that needs the project owner, and the commit hash.
