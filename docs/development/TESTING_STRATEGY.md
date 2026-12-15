# Testing Strategy — KIUT Cyber CTF

How the project is tested, and what must be covered before a real competition.

The security test list is in [SECURITY_TESTING.md](../security/SECURITY_TESTING.md). This document covers the overall approach and the non-security coverage.

---

## 1. Levels

| Level | What it checks | Speed | Where |
|---|---|---|---|
| Unit | One service function, one rule, one serialiser | Fast | Next to the code |
| Integration | Service + database, transactions, constraints | Medium | Application test modules |
| API | The HTTP layer: auth, permissions, status codes, payload shape | Medium | `tests/api/` |
| Frontend component | Rendering, states, form behaviour | Fast | Frontend test suite |
| End-to-end | A critical journey through the real stack | Slow | Run before release |

Prefer the lowest level that can prove the rule. Use the API level when the risk is a missing permission or a wrong payload.

## 2. What must be covered

### Backend

| Area | Required tests |
|---|---|
| Accounts | Registration, login, logout, recovery, account states |
| Authorisation | Every role × every sensitive endpoint, both allowed and refused |
| Registration | Submit, reserve, verify, approve, reject, cancel, expire |
| Quotas | Capacity arithmetic, concurrent reservation, allocation changes |
| Challenges | Create, publish, availability window, role-specific payloads |
| Attachments | Authorised download, unauthorised refusal, upload validation |
| Submissions | Every outcome in the pipeline, duplicates, deadline, rate limit |
| Scoring | Fixed values, ledger entries, corrections, reversals, totals |
| First blood | Exactly one winner, including under concurrency |
| Leaderboard | Ordering, tie-break, freeze, publication |
| Tickets | Issue, validate, duplicate, revoke, reissue |
| Administration | Permission enforcement, audit entries for each privileged action |
| Audit | Content rules: no secrets, no documents, correct actor and target |

### Frontend

| Area | Required tests |
|---|---|
| Auth state | Login, logout, session expiry handling, redirect to login |
| Route guards | Competitor, guest and admin areas |
| Guest UI | Never renders description, hints or attachments |
| Submission form | Feedback for each outcome code |
| Leaderboard | Renders loading, empty, error, and frozen states |
| Check-in screen | Clear result states, no optimistic admission |

### End-to-end journeys

1. Register as a competitor → approve as an admin → log in → solve a challenge → see the score and rank.
2. Register as a guest → approve → confirm the challenge detail shows metadata only and no submission control.
3. Register when the university is full → accept the guest option → receive a ticket.
4. Admin creates a challenge → publishes → competitor solves it → first blood appears.
5. Admin corrects a score → the competitor sees the corrected history → the leaderboard updates.
6. Approved attendee shows a ticket → operator checks in → a second attempt is refused.

## 3. Concurrency testing

A separate section, because a sequential test cannot prove these rules.

| Rule | How to test |
|---|---|
| Quota safety | Two or more database connections, each reserving the last seat, in parallel; assert exactly one success |
| Duplicate solve | Parallel correct submissions for the same (competitor, challenge); assert one solve |
| First blood | Parallel correct submissions by two competitors; assert one first-blood record |
| Single check-in | Parallel validate calls for one ticket; assert one success |
| Allocation change during a burst | Lower the limit while reservations are in flight; assert the limit holds |

Mechanisms: threads with separate connections, or explicit transaction control in the test. Do not fake concurrency by calling the service twice in a row.

## 4. Test data

| Rule | Detail |
|---|---|
| Factories, not fixtures with real people | Generate names and emails |
| No real identification documents | Use a synthetic text or image file |
| No real flags in test code that match production | Test flags are obviously fake (`KIUT{test_flag_1}`) |
| Time control | Use an injectable clock or frozen time for deadline tests |
| Isolation | Each test starts from a known database state |

## 5. Determinism

- Time-dependent tests control the clock, not sleep.
- Order-dependent assertions are avoided; if a test needs ordering, it asserts the ordering rule explicitly.
- Random values in tests are seeded or generated from factories.
- A flaky test is a bug in the test or the code. Do not retry it away.

## 6. What not to do

| Avoid | Reason |
|---|---|
| Testing only the happy path | The refusals are the product |
| Asserting on a mock instead of behaviour | Proves nothing about the rule |
| A single giant end-to-end test for everything | Slow and unclear when it fails |
| Disabling a failing security test | Hides a real defect |
| A coverage target as the goal | Coverage does not equal correctness; cover the rules |

## 7. Running the checks

| Change | Minimum check |
|---|---|
| Documentation | Read the change; check links and Mermaid syntax |
| Backend logic | The tests for that application, plus the type or import check |
| API surface | The API tests for that area |
| Authorisation | The authorisation tests plus the security list for that endpoint |
| Frontend | Typecheck and the component tests for the changed feature |
| Before release | The full suite plus the manual security review |

## 8. Before the first live event

A release gate, not a suggestion:

- [ ] All authorisation tests pass.
- [ ] All guest isolation tests pass.
- [ ] All concurrency tests pass.
- [ ] Flag validation and scoring integrity tests pass.
- [ ] Quota tests pass with the real allocation policy.
- [ ] Ticket check-in tests pass, including duplicate attempts.
- [ ] The audit log was reviewed after a full administrative walkthrough.
- [ ] Backup and restore was actually performed once.
- [ ] The check-in flow was tried on a phone.

## Related documents

- [Security testing](../security/SECURITY_TESTING.md)
- [Development standards](DEVELOPMENT_STANDARDS.md)
- [Requirements](../product/REQUIREMENTS.md)
