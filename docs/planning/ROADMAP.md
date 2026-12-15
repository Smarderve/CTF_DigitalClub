# Roadmap — KIUT Cyber CTF

This roadmap lists the milestones from the current documentation stage to the first real competition. It describes outcomes, not dates. Dates are set by the project owner.

**Current state:** documentation and foundation stage. No application code exists.

Open decisions that block a milestone are marked with `D-xx` and are tracked in the [decision register](DECISION_REGISTER.md).

---

## Milestone overview

```mermaid
flowchart LR
    M0["M0 Documentation\n(current)"] --> M1["M1 Decisions\nand backend foundation"]
    M1 --> M2["M2 Identity, registration\nand allocations"]
    M2 --> M3["M3 Challenges, submissions\nand scoring"]
    M3 --> M4["M4 Leaderboard, tickets\nand administration"]
    M4 --> M5["M5 Security review\nand rehearsal"]
    M5 --> M6["M6 First live\ncompetition"]
```

| Milestone | Outcome | Main exit condition |
|---|---|---|
| M0 | Documentation foundation | This documentation set is reviewed and committed |
| M1 | Decisions closed, backend foundation ready | D-01, D-02 and D-10 confirmed; project skeleton, settings and database baseline runnable |
| M2 | A competitor or guest can register and be approved | Registration, quotas, review and account activation work end to end with concurrency tests |
| M3 | A competitor can solve a challenge and receive points | Flag validation, ledger, duplicate-solve protection and first blood pass their tests |
| M4 | The event can be run and observed | Leaderboard, tickets, check-in, admin modules and audit work end to end |
| M5 | The platform is ready for a real event | Security tests pass; a full dress rehearsal with test accounts succeeds |
| M6 | First live competition | The event runs, closes and publishes results |

Detailed phases with entry and exit criteria are in [IMPLEMENTATION_PHASES.md](IMPLEMENTATION_PHASES.md).

---

## M0 — Documentation foundation (current)

**Done when:** the repository contains the document set listed in [docs/README.md](../README.md), the consistency checklist passes, and the documentation is committed.

No code is written in this milestone.

---

## M1 — Decisions and backend foundation

**Goal:** close the decisions that shape the code structure, then create a working backend baseline.

- Close D-01 (engine), D-02 (authentication scheme) and D-10 (admin roles). D-05 (registration fields) must close before M2 starts.
- Create the Django project with the ten applications from [BACKEND_ARCHITECTURE.md](../architecture/BACKEND_ARCHITECTURE.md).
- Configure PostgreSQL, Argon2id, session and CSRF settings (or the chosen token settings), logging and error responses.
- Define the API version prefix `/api/v1/` and the error envelope.
- Set up the test runner and the lint and type checks named in [DEVELOPMENT_STANDARDS.md](../development/DEVELOPMENT_STANDARDS.md).
- Do not add Redis or Celery unless a requirement in this milestone needs them.

**Exit:** the backend starts locally, connects to PostgreSQL, serves a health endpoint, and its base test suite and checks pass.

---

## M2 — Identity, registration and allocations

**Goal:** a person can create an account, apply as a competitor or guest, and be approved or rejected.

- Accounts: registration, email verification, login, logout, password change, recovery, account states.
- Universities and allocations: editable allocations with the default policy (KIUT 5/unlimited, other 5/10) as data.
- Registration: separate competitor and guest flows, atomic slot reservation, capacity checks, full-quota messages and the guest fallback.
- Review: administrator queue, verification record, approve, reject, reason, notification.
- Close D-07 (cancellation and expiry) before building release and expiry.
- Background expiry job only if D-07 requires time-based expiry.

**Exit:** concurrent registration tests (RQ group in [SECURITY_TESTING.md](../security/SECURITY_TESTING.md)) pass; quota never exceeds the limit; full-quota path shows the KIUT Digital Club contact route.

---

## M3 — Challenges, submissions and scoring

**Goal:** a competitor can browse available challenges, submit a flag and receive points exactly once.

- Challenge categories and challenges: draft, published, available; create, edit, remove rules.
- Attachments: upload validation, private storage, authenticated download.
- Flags: server-side storage, comparison, no flag in any response.
- Hints: model supports free, limited and point-cost modes (D-06 decides the policy).
- Submissions: the full validation pipeline, invalid and valid attempt records, rate limits.
- Scoring: fixed value; dynamic value once D-03 is confirmed; score ledger; administrative adjustment workflow.
- First blood: atomic claim under concurrent correct submissions; duplicate-solve uniqueness constraint.
- Close D-09 only if live challenges are in scope for the first event.

**Exit:** flag validation, scoring integrity, duplicate and concurrent submission tests (FV and SI groups) pass; the ledger is append-only.

---

## M4 — Leaderboard, tickets and administration

**Goal:** the event can be operated and watched.

- Leaderboard: rebuildable projection from the ledger, ranking, tie-break once D-04 is confirmed, freeze and final results snapshot.
- Live updates: implement the transport chosen in D-08; polling is the default until then.
- Tickets: issue on approval, QR display, backend validation, single-use check-in, states; close D-11 before revocation and reissue.
- Administration: the 22 modules in [ADMINISTRATION.md](../modules/ADMINISTRATION.md), permission checks, role bundles from D-10.
- Audit log: privileged actions, security events, no secrets in entries.
- Announcements.
- Close D-13 before exposing the public leaderboard and solve activity.

**Exit:** a test run of the full event lifecycle from creation to results publication succeeds; check-in rejects duplicate use; audit entries exist for privileged actions.

---

## M5 — Security review and rehearsal

**Goal:** prove the platform is ready for real participants.

- Run the tests in [SECURITY_TESTING.md](../security/SECURITY_TESTING.md): AU, AZ, GI, FV, SI, CC, RQ, FA, TK, AP and LC where live challenges exist.
- Guest isolation check: call every competitor endpoint as a guest and confirm refusal.
- Dependency and secret scanning.
- Manual review of authentication, access control, file upload and scoring.
- A dress rehearsal with test competitors, guests and administrators on the planned event setup.
- Data protection review: what personal data is collected, where it is stored, how long it is kept ([DATA_PROTECTION.md](../security/DATA_PROTECTION.md)).

**Exit:** no open high-severity findings; rehearsal completes without a manual database fix.

---

## M6 — First live competition

**Goal:** run the competition for real.

- Create the event, configure quotas, open registration, review applications.
- Issue tickets, run check-in at the venue.
- Open the competition, monitor submissions and first blood, close, verify scores, publish results.
- Archive the event according to D-12 and D-13.

**After the event:** record what failed, update this roadmap and the decision register.

---

## Out of scope for the first release

These items are not planned before M6 unless the owner asks:

- Team competitions.
- Live challenge provisioning beyond what D-09 confirms for the first event.
- Public post-event write-up archive (D-12 option C).
- Native mobile applications.
- Multi-event tenancy beyond the data model supporting more than one event.
