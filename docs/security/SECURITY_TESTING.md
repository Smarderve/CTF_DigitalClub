# Security Testing — KIUT Cyber CTF

What must be tested before the platform can run a real competition, and how.

A security-sensitive feature is not complete without tests. This document is the floor, not the ceiling.

---

## 1. Principles

1. Test the **rule**, not the endpoint's happy path. If a rule matters, assert the refusal.
2. Test **both directions**: allowed cases succeed, forbidden cases fail closed.
3. Test **concurrency** where the rule depends on it. A sequential test cannot prove quota safety or single-use.
4. Test through the **API**, not only the service, because that is where a missing permission class lives.
5. Keep security tests in the routine check, not in a separate run that nobody triggers.

## 2. Authentication tests

| ID | Test | Expected |
|---|---|---|
| AU-01 | Login with correct credentials | Session established, user and role returned |
| AU-02 | Login with a wrong password | `401`, generic message |
| AU-03 | Login with an unknown email | `401`, same message and comparable timing as AU-02 |
| AU-04 | Repeated failed logins | `429` after the threshold; audit entry recorded |
| AU-05 | Login for a `SUSPENDED` account | Refused |
| AU-06 | Login for `PENDING_VERIFICATION` | Refused with a verification message |
| AU-07 | Session invalid after logout | `401` on the next request |
| AU-08 | Password change invalidates other sessions | Other sessions get `401` |
| AU-09 | Recovery token reuse | Second use refused |
| AU-10 | Recovery token expiry | Expired token refused |
| AU-11 | Recovery request for unknown email | Identical response to a known email |
| AU-12 | CSRF token missing on a state change | `403` |
| AU-13 | Administrator login without MFA | Privileged access refused until MFA completes |
| AU-14 | Password hash is Argon2id | Stored value uses the Argon2 prefix |

## 3. Authorisation tests

| ID | Test | Expected |
|---|---|---|
| AZ-01 | Anonymous calls any `/admin/*` route | `401` |
| AZ-02 | Guest calls `POST /submissions/` | `403`, nothing recorded as a solve |
| AZ-03 | Guest calls an attachment endpoint | `403`, no bytes |
| AZ-04 | Guest calls a hints endpoint | `403` |
| AZ-05 | Competitor requests another competitor's registration | `403` or `404`, no data |
| AZ-06 | Competitor requests another competitor's score history | `403` or `404` |
| AZ-07 | Competitor PATCHes their own registration `status` | `400` or `403`, status unchanged |
| AZ-08 | Administrator without `challenge.flag` reads a challenge | Flag field absent |
| AZ-09 | Administrator without `scoring.adjust` posts a correction | `403` |
| AZ-10 | Administrator tries to decide their own registration | `403` |
| AZ-11 | Administrator tries to adjust their own score | `403` |
| AZ-12 | Venue operator calls a challenge-management endpoint | `403` |
| AZ-13 | Every registered API route has an explicit permission class | Automated route inventory check |
| AZ-14 | Any new endpoint added without a permission class | The default deny makes the test fail |

## 4. Guest isolation tests

These protect the product boundary. They are mandatory.

| ID | Test | Expected |
|---|---|---|
| GI-01 | Guest challenge detail payload | No `description` key |
| GI-02 | Guest challenge detail payload | No `hints`, `attachments`, `flag`, `expected_answer` keys |
| GI-03 | Guest challenge list payload | Same field set as the contract; names, categories, difficulty only |
| GI-04 | Guest leaderboard payload | No email, university registration number, documents |
| GI-05 | Guest activity feed | No description or hint text |
| GI-06 | Guest deep-link to a challenge description field | Field absent, not empty |
| GI-07 | Guest tries an attachment id from a competitor's browser | `403` |
| GI-08 | Guest tries to submit a known correct flag | `403`, no solve, attempt recorded |

## 5. Flag validation and submission tests

| ID | Test | Expected |
|---|---|---|
| FV-01 | Correct flag, first solve | `201`, solve created, ledger entry, first blood |
| FV-02 | Correct flag, already solved | `200 ALREADY_SOLVED`, no second solve, no points |
| FV-03 | Incorrect flag | `200 INCORRECT`, attempt recorded, no solve |
| FV-04 | Good flag with a different case, case-sensitive challenge | Incorrect |
| FV-05 | Good flag with surrounding whitespace, trim enabled | Correct |
| FV-06 | Flag for an unavailable challenge | `404`, no solve |
| FV-07 | Submission after `CLOSED` | `409`, no solve |
| FV-08 | Submission from a guest | `403` |
| FV-09 | Submission from an `UNDER_REVIEW` registration | `403 NOT_ELIGIBLE` |
| FV-10 | Submission with extra fields (`points`, `solved`, `user_id`) | `400`, nothing recorded as a solve |
| FV-11 | Submission for another user's challenge attempt | Impossible: identity is from the session |
| FV-12 | Response body never contains the expected flag | Assert on the raw payload |
| FV-13 | Rate limit exceeded | `429` with `Retry-After`, attempt recorded |
| FV-14 | Attempt log does not contain the plaintext correct flag | Assert on the stored record |

## 6. Scoring integrity tests

| ID | Test | Expected |
|---|---|---|
| SI-01 | Fixed challenge awards the configured value | Ledger entry matches |
| SI-02 | Changing the challenge value after solves | Earlier ledger entries unchanged |
| SI-03 | Administrative correction | New entry appended; original retained |
| SI-04 | Correction without a reason | `400` |
| SI-05 | Total equals the sum of ledger entries | Assert after a sequence of operations |
| SI-06 | Reversal of a correction | Another new entry, total correct |
| SI-07 | Duplicate award attempt | Prevented by the unique constraint |
| SI-08 | Ledger has no update or delete path | Code-level assertion and API-level refusal |
| SI-09 | Consistency check detects a deliberately corrupted projection | Check fails and blocks publication |
| SI-10 | Dynamic value (D-03 accepted) | Deterministic for a given solve count; logarithmic decay formula in ADR-006 |
| SI-11 | Formula boundaries (`solve_count_before` = 0, 1, `decay_span`-1, `decay_span`, `decay_span`+1; `minimum_points = initial_points`; `decay_span = 1`; rounding; invalid parameters refused) | Expected values match the documented formula; value never below `minimum_points` or above `initial_points` |
| SI-12 | Frozen awards | Later solves and rule changes do not change an existing ledger entry; exceptional retroactive change creates a separate audited `RULE_REVALUATION` entry |
| SI-13 | Leaderboard tie-break (D-04) | Order is points → solves → earlier time final total reached; deterministic across rebuilds |
| SI-14 | Score adjustment approval (D-10) | Adjustment over 10% of the current leader's score or after publication requires a second authorised approver; requester cannot approve own request; reason and audit required |
| SI-15 | Free hints (D-06) | Hint access writes no ledger entry; guest refused; per-challenge limit enforced |

## 7. Concurrency tests

| ID | Test | Expected |
|---|---|---|
| CC-01 | N parallel registrations for a university with 1 seat | Exactly 1 reserved, N−1 receive no capacity |
| CC-02 | Parallel approvals near the limit | Never exceeds the limit |
| CC-03 | Parallel correct submissions for one challenge by different users | Exactly one first blood |
| CC-04 | Parallel correct submissions by the same user | Exactly one solve |
| CC-05 | Parallel ticket check-ins | Exactly one success |
| CC-06 | Allocation lowered during a burst | Limit respected; no negative availability |

How to test: open separate transactions/connections in the test, not sequential calls in one thread. A sequential test gives false confidence.

## 8. Registration and quota tests

| ID | Test | Expected |
|---|---|---|
| RQ-01 | Competitor registration when seats exist | Reserved, `UNDER_REVIEW` |
| RQ-02 | Competitor registration when seats are full, guest seats exist | Guest option offered with the correct message |
| RQ-03 | Both audiences full | Explicit message with the club contact route |
| RQ-04 | Duplicate registration number for the same university and event | Rejected |
| RQ-05 | Duplicate email for the same event | Rejected |
| RQ-06 | Allocation value changed by an administrator | Capacity follows the new value |
| RQ-07 | Allocation lowered below reservations | Refused, or forced with audit |
| RQ-08 | Rejection releases the seat | Availability increases by one |
| RQ-09 | No hard-coded 5 or 10 in application code | Static check or review |
| RQ-10 | Unlimited guest capacity never blocks, but rate limits apply | Behaviour verified |

## 9. File access tests

| ID | Test | Expected |
|---|---|---|
| FA-01 | Competitor downloads an attachment | `200` with the correct content type |
| FA-02 | Guest downloads an attachment | `403` |
| FA-03 | Anonymous downloads an attachment | `401` |
| FA-04 | Attachment path is not reachable from the public media path | Direct request fails |
| FA-05 | Oversized upload | `413` |
| FA-06 | Upload with a mismatched extension and content | `400` |
| FA-07 | Upload with a path traversal filename | Stored name is generated; no traversal |
| FA-08 | Identity document requested without `registration.review` | `403` |
| FA-09 | Document download is audited | Audit entry exists |

## 10. Ticket and check-in tests

| ID | Test | Expected |
|---|---|---|
| TK-01 | Valid ticket check-in | Success, timestamp and operator recorded |
| TK-02 | Second check-in of the same ticket | Refused, original time shown |
| TK-03 | Ticket for a rejected registration | Refused |
| TK-04 | Revoked ticket | Refused with reason |
| TK-05 | Random reference | Refused as invalid |
| TK-06 | Ticket QR payload contains no personal data | Assert on generation output |
| TK-07 | Non-operator calls check-in | `403` |
| TK-08 | Parallel check-ins | Exactly one success |
| TK-09 | Reissued ticket: old reference invalid, new valid; `replacement_of_id` recorded; old revoked before insert | Verified |
| TK-10 | Normal reissue of a checked-in ticket | Refused; correction requires Super Administrator authorization, mandatory reason, second approver and preserves the original check-in record |

## 11. API security tests

| ID | Test | Expected |
|---|---|---|
| AP-01 | CORS from an unlisted origin | Refused |
| AP-02 | Request body over the size limit | `413` |
| AP-03 | List endpoint page size above the cap | Capped |
| AP-04 | Filter parameter not in the allow list | `400` or ignored per contract |
| AP-05 | Mass assignment attempt on a writable endpoint | Read-only fields unchanged |
| AP-06 | Error responses | No stack trace, no SQL, no internal path |
| AP-07 | Object enumeration over sequential ids | NotFound for non-owned objects |
| AP-08 | Invalid content type | `415` |
| AP-09 | Unknown route | `404`, no route inventory leaking |
| AP-10 | Security headers present | HSTS, nosniff, frame options, CSP |

## 12. Live challenge environment tests

Live challenges are deferred and not part of the first release (D-09 accepted: static challenges only). LC tests apply only after a future approved live deployment:

| ID | Test | Expected |
|---|---|---|
| LC-01 | Target cannot reach the database | Connection refused or blocked |
| LC-02 | Target cannot reach the API's internal network | Blocked |
| LC-03 | Competitor cannot reach another competitor's instance | Blocked |
| LC-04 | Instance expiry | Target stops responding; lifecycle recorded |
| LC-05 | Resource caps | A resource-heavy target cannot starve the platform |

## 13. Dependency and configuration checks

| Check | Frequency |
|---|---|
| Dependency vulnerability scan | Every dependency change and before the event |
| Pinned versions in the lock file | Every change |
| `DEBUG` is off in shared environments | Release checklist |
| Secrets absent from the repository | Every commit; a scanning hook is recommended |
| Default `SECRET_KEY` not in use | Release checklist |
| Cookie flags correct | Release checklist |

## 14. Manual security review

Before the first live event:

1. Read the permission matrix against the implemented endpoints, route by route.
2. Attempt guest isolation manually with a guest account and an HTTP client.
3. Attempt the client-tampering case by hand: submit points, user ids, solved flags.
4. Review upload handling and document access on a real uploaded file.
5. Review the audit log after a scripted sequence of administrative actions, and confirm nothing sensitive is recorded.
6. Attempt quota overselling with a small script against a staging environment.
7. Review error pages for information disclosure.
8. Test the check-in experience on an actual phone.

## 15. Reporting a failure

A failing security test blocks the release of the affected feature. Fix the cause. Do not weaken the assertion, skip the test, or move it to a separate suite.

## Related documents

- [Threat model](THREAT_MODEL.md)
- [Access control](ACCESS_CONTROL.md)
- [Testing strategy](../development/TESTING_STRATEGY.md)
- [Requirements](../product/REQUIREMENTS.md) — SR-09
