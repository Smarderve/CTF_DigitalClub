# Roadmap — KIUT Cyber CTF

This roadmap lists the milestones from the current documentation stage to the first real competition. It describes outcomes, not dates. Dates are set by the project owner.

**Current state:** approved documentation baseline; no application code exists. Decisions **D-01 to D-15** are accepted (2026-12-15). One decision, **D-16** (registration without a university), is open.

**Related:** [IMPLEMENTATION_PHASES.md](IMPLEMENTATION_PHASES.md) · [DECISION_REGISTER.md](DECISION_REGISTER.md) · [IMPLEMENTATION_READINESS.md](IMPLEMENTATION_READINESS.md)

---

## Milestone overview

```mermaid
flowchart LR
    M0["M0 Documentation\n(complete)"] --> M1["M1 Backend\nfoundation"]
    M1 --> M2["M2 Identity, registration\nand allocations"]
    M2 --> M3["M3 Challenges, submissions\nand scoring"]
    M3 --> M4["M4 Leaderboard, tickets\nand administration"]
    M4 --> M5["M5 Security review\nand rehearsal"]
    M5 --> M6["M6 First live\ncompetition"]
```

| Milestone | Outcome | Main exit condition |
|---|---|---|
| M0 | Approved documentation baseline | Decisions D-01 to D-15 accepted; consistency checks pass; committed |
| M1 | Backend foundation ready | Project skeleton, settings, sessions/CSRF, database baseline runnable; import linter and tests set up |
| M2 | A competitor or guest can register and be approved | Registration, quotas, 72-hour expiry/release, review and account activation work end to end with concurrency tests |
| M3 | A competitor can solve a challenge and receive points | Flag validation, fixed and logarithmic dynamic scoring, ledger, duplicate-solve protection and first blood pass their tests |
| M4 | The event can be run and observed | Leaderboard, tickets, check-in, admin role bundles and audit work end to end |
| M5 | The platform is ready for a real event | Security tests pass; legal review completed; backup/restore tested; a full dress rehearsal succeeds |
| M6 | First live competition | The event runs, closes, publishes results and archives |

---

## M0 — Documentation foundation (complete)

**Done when:** the repository contains the document set listed in [docs/README.md](../README.md), the consistency checklist passes, decisions D-01 to D-15 are recorded as accepted, and the documentation is committed. No code is written in this milestone.

---

## M1 — Backend foundation

**Goal:** create a working backend baseline using the accepted decisions.

- Create the Django project with the ten applications from [BACKEND_ARCHITECTURE.md](../architecture/BACKEND_ARCHITECTURE.md) (custom engine, D-01).
- Configure PostgreSQL, Argon2id, server-side sessions and CSRF settings (D-02), logging and error responses.
- Define the API version prefix `/api/v1/` and the error envelope.
- Set up the test runner, lint and type checks, import linter and contract check named in [DEVELOPMENT_STANDARDS.md](../development/DEVELOPMENT_STANDARDS.md).
- Do not add Redis or Celery unless a requirement in this milestone needs them.

**Exit:** the backend starts locally, connects to PostgreSQL, serves a health endpoint, and its base test suite and checks pass.

---

## M2 — Identity, registration and allocations

**Goal:** a person can create an account, apply as a competitor or guest, and be approved or rejected.

- Accounts: registration, email verification, login, logout, password change, recovery, account states, admin MFA (D-02, D-10).
- Universities and allocations: editable allocations with the default policy (KIUT 5/unlimited, other 5/10) as data.
- Registration: separate competitor and guest flows with D-05 fields, atomic slot reservation, capacity checks, full-quota messages and the guest fallback.
- Review: administrator queue, verification record, approve, reject, reason, notification.
- Lifecycle: 72-hour review window, automatic expiry job and release rules (D-07); 48-hour audited extension.
- D-16: resolve how a person without a university registers before building that path.

**Exit:** concurrent registration tests (RQ group in [SECURITY_TESTING.md](../security/SECURITY_TESTING.md)) pass; quota never exceeds the limit; full-quota path shows the KIUT Digital Club contact route; expired reservations release capacity.

---

## M3 — Challenges, submissions and scoring

**Goal:** a competitor can browse available challenges, submit a flag and receive points exactly once.

- Challenge categories and challenges: draft, published, available; static challenges only (D-09).
- Attachments: upload validation, private storage, authenticated download; archived removal (D-12).
- Flags: server-side storage, comparison, no flag in any response.
- Hints: free with configurable per-challenge access limits; guests refused (D-06).
- Submissions: the full validation pipeline, invalid and valid attempt records, rate limits.
- Scoring: fixed values and the deterministic logarithmic dynamic formula (D-03); score ledger; administrative adjustment workflow with the D-10 second-approval rule.
- First blood: atomic claim under concurrent correct submissions; duplicate-solve uniqueness constraint.

**Exit:** flag validation, scoring integrity, dynamic-formula boundary tests, duplicate and concurrent submission tests (FV and SI groups) pass; the ledger is append-only.

---

## M4 — Leaderboard, tickets and administration

**Goal:** the event can be operated and watched.

- Leaderboard: rebuildable projection from the ledger, deterministic ranking (D-04), public-listing opt-out (D-13), optional freeze default OFF (D-14) and final results snapshot.
- Live updates: polling with the D-08 defaults and backoff.
- Tickets: issue on approval, QR display, backend validation, single-use check-in, states, revoke-first reissue and checked-in correction workflow (D-11).
- Administration: the 22 modules in [ADMINISTRATION.md](../modules/ADMINISTRATION.md), permission checks, the eight role bundles (D-10).
- Audit log: privileged actions, security events, no secrets in entries.
- Announcements.

**Exit:** a test run of the full event lifecycle from creation to results publication succeeds; check-in rejects duplicate use; audit entries exist for privileged actions; an opted-out competitor is hidden from the public board.

---

## M5 — Security review and rehearsal

**Goal:** prove the platform is ready for real participants.

- Run the tests in [SECURITY_TESTING.md](../security/SECURITY_TESTING.md): AU, AZ, GI, FV, SI, CC, RQ, FA, TK, AP. The LC group does not apply in the first release (live challenges deferred, D-09).
- Guest isolation check: call every competitor endpoint as a guest and confirm refusal.
- Dependency and secret scanning.
- Manual review of authentication, access control, file upload and scoring.
- Backup/restore test, including re-applying retention deletions after a restore (D-15).
- Privacy/legal review of Tanzanian obligations; privacy notice published with retention periods.
- A dress rehearsal with test competitors, guests and administrators on the planned event setup.

**Exit:** no open high-severity findings; legal review completed; rehearsal completes without a manual database fix.

---

## M6 — First live competition

**Goal:** run the competition for real.

- Create the event, configure quotas and freeze (default OFF), open registration, review applications.
- Issue tickets, run check-in at the venue.
- Open the competition, monitor submissions and first blood, close, verify scores, publish results.
- Archive the event: original challenge attachments removed from active storage (D-12); retention jobs follow D-15.

**After the event:** record what failed, apply the retention schedule, update this roadmap and the decision register.

---

## Out of scope for the first release

These items are not planned before M6 unless the owner asks:

- Team competitions.
- Live challenge infrastructure (D-09).
- Paid or point-deducted hints (D-06).
- WebSockets or SSE infrastructure (D-08; SSE only on measured need).
- Public post-event write-up archive as original files (only sanitized exports, D-12).
- Native mobile applications.
- Multi-event tenancy beyond the data model supporting more than one event.
