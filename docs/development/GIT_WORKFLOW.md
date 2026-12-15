# Git Workflow — KIUT Cyber CTF

Rules for working in this repository safely. Several agents and people share it.

---

## 1. Non-negotiable rules

| # | Rule |
|---|---|
| G1 | **Never push, deploy or publish without explicit authorization.** An authorization covers the exact action asked for, once. |
| G2 | Never use destructive commands: `git reset --hard`, `git checkout -- .`, `git clean -fd`, force push, history rewrite of shared branches. |
| G3 | Never run `git add -A`, `git add .` or `git commit -a`. Stage explicit paths. |
| G4 | Never discard changes you did not create. |
| G5 | Inspect before you act: `git status`, `git branch --show-current`, `git log --oneline -10`. |
| G6 | Do not commit secrets, credentials, local database files, build output or editor files. |
| G7 | Do not amend or rebase a commit that someone else may have based work on. |

## 2. Start-of-work checklist

```text
1. git status                     # what is already changed?
2. git branch --show-current      # where am I?
3. git log --oneline -10          # what happened recently?
4. Read the relevant docs/ file   # what is the rule I am about to change?
5. Confirm the intended file list # what will I touch?
```

If the working tree has changes you did not make, leave them alone. Mention them in your report.

## 3. Branching

| Branch | Purpose |
|---|---|
| `main` | The integration branch. It must build. |
| `docs/<topic>` | Documentation changes |
| `feat/<topic>` | A feature |
| `fix/<topic>` | A defect fix |
| `chore/<topic>` | Tooling, dependencies, housekeeping |

Rules:

- One branch, one purpose.
- Rebase or merge from `main` only in ways that preserve others' commits.
- Do not delete a branch someone else is using.

## 4. Commits

### Format

```text
type(scope): short imperative summary

Why this change exists, in one or two sentences.
```

Types: `docs`, `feat`, `fix`, `refactor`, `test`, `chore`, `perf`, `security`.

Examples:

```text
docs: establish KIUT Cyber CTF project documentation
feat(registrations): reserve competitor slots atomically
fix(scoring): keep ledger entries immutable on correction
security(submissions): reject unexpected fields in flag submission
```

### Rules

- One logical change per commit.
- The summary is in the imperative mood and under ~72 characters.
- The body explains *why*, not a restatement of the diff.
- Reference a requirement ID when relevant (`FR-ALLOC-05`).
- Do not commit generated files, local databases or secrets.

## 5. Staging

```text
git status --short          # see the full picture
git diff <path>             # review content, not just names
git add <explicit paths>    # only the intended files
git diff --cached           # review what will be committed
git commit -m "..."         # then commit
```

If `git diff --cached` shows a file you did not intend to include, unstage it explicitly.

## 6. Verification before commit

| Change | Verify |
|---|---|
| Documentation | `git diff --stat`; check that relative links resolve; check Mermaid blocks render |
| Backend | The relevant tests and the import/type check |
| Frontend | Typecheck and the relevant component tests |
| Security-sensitive | The matching tests in [SECURITY_TESTING.md](../security/SECURITY_TESTING.md) |

Do not commit a change that fails its own check.

## 7. Reporting a commit

When you finish, report:

- The commit hash.
- The list of changed files.
- What you verified and how.
- What you could not verify.
- Any decision that needs the project owner.

## 8. Working with other agents

| Situation | Behaviour |
|---|---|
| You find uncommitted changes you did not make | Leave them. Do not stage, revert or reformat them. |
| You need a file another agent is editing | Coordinate; do not overwrite blindly |
| You find a stale document | Fix it only if it is in scope of your task; otherwise report it |
| You disagree with a documented decision | Record the concern in the decision register; do not silently change behaviour |

## 9. Releases

Not defined yet. When releases start, they must include: a version tag, a changelog entry, a migration check, and the release gate in [TESTING_STRATEGY.md](TESTING_STRATEGY.md). Tagging and pushing remain subject to explicit authorization.

## Related documents

- [Development standards](DEVELOPMENT_STANDARDS.md)
- [Agent instructions](../../AGENTS.md)
- [Testing strategy](TESTING_STRATEGY.md)
