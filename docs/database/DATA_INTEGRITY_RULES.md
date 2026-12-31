# Data Integrity Rules — KIUT Cyber CTF

Every integrity rule that must hold, where it is enforced, and how it is tested. A rule marked **DB** is a database constraint; **TX** is a transactional service rule; **SVC** is a service-level guard; **POLICY** is an operational rule that cannot be expressed in the schema.

**Status:** approved logical design reflecting decisions D-01 to D-15 (accepted 2026-12-15). No schema exists. Rule IDs (`INT-xx`) are referenced by tests and by the implementation phases.

---

## 1. Rule format

| Column | Meaning |
|---|---|
| ID | Stable rule identifier |
| Rule | What must be true |
| Enforced by | **DB** constraint / index, **TX** transaction + lock, **SVC** service guard, **POLICY** operational |
| Where | Table or service |
| Test | How it is verified |

A rule with more than one enforcement layer is listed with all layers. **DB is the backstop**; the service layer exists so the user gets a clear result and so no caller can bypass the rule.

---

## 2. Identity and access

| ID | Rule | Enforced by | Where | Test |
|---|---|---|---|---|
| INT-01 | Email is unique among users, case-insensitively | DB unique index on `lower(email)` | `users` | Insert duplicate email with different case fails |
| INT-02 | Account state is one of the four canonical values | DB CHECK | `users` | Invalid state rejected |
| INT-03 | Password is stored only as an Argon2id hash; no plaintext password column exists | SVC + schema review | `accounts` | Schema has no password field; unit test verifies hasher |
| INT-04 | An account token is single use and expiring | SVC (conditional update on `used_at IS NULL AND expires_at > now()`) | `accounts` | Reuse fails; expired token fails |
| INT-05 | An active administrative grant is unique per `(user, permission_code, event)` | DB partial unique index where `revoked_at IS NULL` | `administrator_permissions` | Duplicate active grant rejected |
| INT-05a | Permission codes come from the fixed code list | DB CHECK on the code list or service validation | `administrator_permissions` | Unknown code rejected |
| INT-05b | A user cannot grant a permission to themselves | SVC | `accounts.grant_permission` | Self-grant raises `PermissionDenied` |

---

## 3. Events and allocations

| ID | Rule | Enforced by | Where | Test |
|---|---|---|---|---|
| INT-06 | Event state is one of the nine canonical values | DB CHECK | `events` | Invalid state rejected |
| INT-07 | Event schedule is ordered: registration close ≥ registration open; ends > starts | DB CHECK | `events` | Invalid ordering rejected |
| INT-08 | State changes only through allowed transitions | SVC + TX (row lock on the event, read current state, validate transition, update, audit in one transaction) | `events.transition_event` | Every invalid transition returns 409; concurrent transitions serialise |
| INT-09 | A new event gets allocations copied from the policy template; editing one event never changes another | SVC | `events.create_event` / `universities` | Two events, change one limit, other unchanged |
| INT-10 | Allocation limits are NULL (unlimited) or ≥ 0; reserved counters are ≥ 0 | DB CHECK | `university_allocations` | Negative insert/update rejected |
| INT-11 | Reserved never exceeds a finite limit | DB CHECK `competitor_limit IS NULL OR competitor_reserved <= competitor_limit` (same for guest) + TX conditional update | `university_allocations` | Concurrency test and direct SQL violation both fail |
| INT-12 | Allocation `(event_id, university_id)` is unique | DB unique | `university_allocations` | Duplicate rejected |
| INT-13 | Lowering a limit below the current reserved count is refused unless forced with an audited reason | SVC + TX (lock allocation row) | `universities.set_allocation` | Ordinary lower refused; forced override requires reason and writes audit |

---

## 4. Registration, documents, verification

| ID | Rule | Enforced by | Where | Test |
|---|---|---|---|---|
| INT-14 | One registration per `(event, user)` | DB unique | `registrations` | Second registration same event rejected |
| INT-15 | A competitor registration has an audience `COMPETITOR`, a university and a registration number; a guest registration has `GUEST` | DB CHECK (audience-specific NOT NULL) + SVC | `registrations` | Missing competitor number rejected |
| INT-16 | A university registration number is unique per `(event, university)` for competitors | DB unique on `(event_id, university_id, registration_number_normalized)` where audience = `COMPETITOR` | `registrations` | Two accounts with same number rejected |
| INT-17 | `*_reserved` equals the count of registrations in holding statuses (`SLOT_RESERVED`, `UNDER_REVIEW`, `APPROVED`) | Derived + reconciliation check | `universities` + command | Drift report test |
| INT-18 | Every holding-status registration increments the matching counter exactly once; every release decrements it exactly once | TX: status change and counter change in one `atomic()` block | `registrations` + `universities` | Submit, reject, cancel, approve transitions change the counter exactly as specified |
| INT-19 | A registration status change follows only the allowed transition graph | SVC + TX (row lock on registration) | `registrations` | Invalid transitions rejected; concurrent decisions: one wins, other gets 409 |
| INT-20 | A registration decision is final unless reversed through an audited override | SVC | `registrations.decide_registration` | Second decision returns 409 |
| INT-21 | A decision cannot be made by the applicant | SVC | `registrations.decide_registration` | Self-decision refused |
| INT-22 | Approval creates the ticket in the same transaction as the status change | TX | `registrations.decide_registration` | Failure injection leaves no approved registration without ticket; no ticket for unapproved |
| INT-23 | Rejection, cancellation or expiry revokes any active ticket in the same transaction and releases the slot | TX | `registrations` | After rejection: slot available, ticket `REVOKED` |
| INT-24 | Registration status values are one of the eight canonical values | DB CHECK | `registrations` | Invalid value rejected |
| INT-25 | Every verification record references an existing registration and an existing verifier | DB FK | `registration_verifications` | FK violation rejected |
| INT-26 | Documents belong to exactly one registration; storage keys are unique | DB FK + unique | `registration_documents` | Duplicate storage key rejected |

---

## 5. Challenges and flags

| ID | Rule | Enforced by | Where | Test |
|---|---|---|---|---|
| INT-27 | Challenge slug is unique per event | DB unique `(event_id, slug)` | `challenges` | Duplicate slug in same event rejected; same slug in another event allowed |
| INT-28 | Category slug and display name are unique per event | DB unique `(event_id, slug)` and `(event_id, name)` | `challenge_categories` | Duplicate rejected |
| INT-29 | A challenge references a category of the same event | SVC validates official slug/name on event; FK `PROTECT` prevents deleting referenced categories | `challenges` | Cross-event or invalid category rejected; referenced category delete refused |
| INT-30 | `base_points > 0`; `minimum_points` is nullable, `≥ 0` and `≤ base_points` | DB CHECK | `challenges` | Invalid points rejected |
| INT-31 | A category with challenges cannot be deleted | SVC | `challenges.delete_category` | Refusal names the count |
| INT-32 | An available challenge has at least one flag with a non-empty value | SVC guard in `set_availability` / `publish_challenge` + reconciliation check | `challenges` | Publish without flag refused |
| INT-33 | There is exactly one primary flag per challenge (when flags exist) | DB partial unique index on `(challenge_id)` where `is_primary = true` | `challenge_flags` | Second primary rejected |
| INT-34 | Flag values never appear in any read response, log, audit entry or change log | SVC + serializer absence + scrubbing + contract tests | `challenges`, `audit` | Grep/tests assert no flag field in responses; redaction test on change logs |
| INT-35 | A challenge's availability window is ordered | DB CHECK `available_until IS NULL OR available_from IS NULL OR available_until > available_from` | `challenges` | Invalid window rejected |
| INT-36 | Publication status is one of `DRAFT`, `PUBLISHED`, `ARCHIVED` | DB CHECK | `challenges` | Invalid value rejected |
| INT-37 | One hint access per `(hint, user)` | DB unique | `hint_unlocks` | Duplicate access rejected / idempotent response |
| INT-38 | A hint access creates **no** `HINT` ledger entry in the first release (free hints, D-06); the per-challenge limit (`challenges.hint_access_limit`) counts access rows for the competitor and challenge | SVC + TX + count check | `challenges.access_hint` + `scoring` | Access succeeds with no ledger row; access past the limit is refused; guest refused |

---

## 6. Submissions, solves, scoring

| ID | Rule | Enforced by | Where | Test |
|---|---|---|---|---|
| INT-39 | One solve per `(challenge, user)` | **DB unique** `(challenge_id, user_id)` | `solves` | Duplicate insert fails; API returns `ALREADY_SOLVED` |
| INT-40 | A solve can only be created inside the submission pipeline for an eligible competitor while the event accepts submissions and the challenge is open | SVC + TX | `submissions.submit_flag` → `scoring.record_valid_solve` | Direct service call in closed state refused; guest refused |
| INT-41 | The submission body accepts only `challenge` and `flag`; any other field is rejected | SVC serializer allow-list | `submissions` | `points`, `user_id`, `solved`, `first_blood`, `rank` cause 400 |
| INT-42 | A correct solve creates exactly one award ledger entry linked from the solve | TX + FK + unique | `solves`, `score_ledger_entries` | Solve always has its ledger entry; no orphan entry |
| INT-43 | One active first blood per challenge | **DB partial unique index** on `(challenge_id)` where `voided_at IS NULL` + conditional claim in TX | `first_bloods` | Concurrent correct submissions: exactly one first blood |
| INT-44 | A voided first blood is retained and a promoted solve gets a new row | SVC + partial unique | `first_bloods` | Void then promote: history intact, one active |
| INT-45 | Ledger rows are append-only; there is no update or delete path | SVC (no update/delete methods) + DB privilege recommendation (no UPDATE/DELETE) + code review | `score_ledger_entries` | No API path modifies a row; attempted ORM update in test is blocked or absent |
| INT-46 | `points_delta` is non-zero; administrative entries have a non-empty reason | DB CHECK | `score_ledger_entries` | Zero delta or empty reason rejected for adjustments |
| INT-47 | A correction references the entry it corrects | DB FK `previous_entry_id` + SVC | `score_ledger_entries` | Missing target rejected |
| INT-48 | An administrator cannot adjust their own score | SVC | `scoring.adjust_score` | Self-adjust refused |
| INT-49 | A competitor's total equals the sum of their ledger entries; the leaderboard matches | Derived + consistency check (`run_consistency_check`) | `scoring`, `leaderboard` | Rebuild equals stored totals; publication blocked on mismatch |
| INT-50 | A solve's `points_awarded` and the ledger entry's `points_delta` match for the award entry | SVC + consistency check | `scoring` | Mismatch detected by check |
| INT-51 | Scoring rule `strategy_key` is one of the registered strategies; parameters pass strategy validation | SVC at configuration time + DB CHECK on known keys | `scoring_rules` | Unknown key or invalid params rejected |
| INT-52 | Submission outcome is one of the canonical outcomes; every attempt is recorded | DB CHECK + SVC | `submissions` | Each refusal path writes the matching outcome |
| INT-53 | Submitted values in `submissions` are hashed/truncated; a correct flag is never stored in plaintext | SVC | `submissions` | Inspect stored row after a correct submission |

---

## 7. Leaderboard and results

| ID | Rule | Enforced by | Where | Test |
|---|---|---|---|---|
| INT-54 | One leaderboard entry per `(event, user)` | DB unique | `leaderboard_entries` | Duplicate rejected / upsert |
| INT-55 | Rank is deterministic and never based on row order | SVC ranking function | `leaderboard` | Tied scores resolved by the approved rule; repeated rebuilds give identical order |
| INT-56 | One active exclusion per `(event, user)`; an exclusion requires a reason and actor | DB partial unique + SVC | `leaderboard_exclusions` | Duplicate active exclusion rejected; empty reason rejected |
| INT-57 | A hidden competitor is excluded from public standings but kept in the ledger and solves | SVC | `leaderboard` | Hidden user absent from public list, present in ledger |
| INT-58 | Published results snapshot is immutable; a correction creates a new version | SVC + append-only | `results_snapshots` | Update path absent; version increments |
| INT-59 | Snapshot `(event_id, version)` is unique | DB unique | `results_snapshots` | Duplicate version rejected |

---

## 8. Tickets and check-in

| ID | Rule | Enforced by | Where | Test |
|---|---|---|---|---|
| INT-60 | Ticket reference is unique | DB unique | `tickets` | Duplicate reference rejected |
| INT-61 | At most one active ticket per `(event, registration)` | DB partial unique index where status in (`ISSUED`, `VALID`, `CHECKED_IN`) | `tickets` | Second active ticket rejected unless the first is revoked (reissue revokes first — INT-67) |
| INT-62 | A persisted ticket status is one of the four lifecycle values (`ISSUED`, `VALID`, `CHECKED_IN`, `REVOKED`); `INVALID` is only a check-in validation result for an unresolvable or unapproved reference and is never a stored transition target | DB CHECK + SVC | `tickets`, `check_ins` | Invalid stored value rejected; check-in refusal recorded as `INVALID` outcome |
| INT-63 | A ticket is valid for check-in only when its registration is `APPROVED` | SVC (join check) + ticket revoked on status change | `registrations` | Ticket for rejected/cancelled registration refused |
| INT-64 | A ticket can be checked in once | **DB partial unique index** on `check_ins(ticket_id)` where outcome = `SUCCESS` + TX conditional update on `tickets.checked_in_at IS NULL` | `tickets`, `check_ins` | Two concurrent check-ins: one success, one `ALREADY_CHECKED_IN` |
| INT-65 | Check-in timestamps and operators are recorded for every success | DB NOT NULL on success path + SVC | `check_ins` | Success row has operator and timestamp |
| INT-66 | Every check-in attempt, including refusals, is recorded | SVC | `registrations.check_in_ticket` | Refusal writes a row with the matching outcome |
| INT-67 | Reissue marks the old ticket `REVOKED` **before** inserting the new row, so the partial unique index is never violated; `replacement_of_id` links them; both in one transaction | TX | `registrations.reissue_ticket` | Old revoked, new active, link set; no unique-index conflict on reissue |

---

## 9. Audit

| ID | Rule | Enforced by | Where | Test |
|---|---|---|---|---|
| INT-68 | Privileged changes write an audit entry in the same transaction (fairness-critical actions) | TX | services | Failure injection: no decision without audit entry |
| INT-69 | Audit log is append-only; no update or delete path | SVC + DB privilege recommendation | `audit_logs` | No API path; ORM update absent or blocked |
| INT-70 | Audit entries never contain passwords, hashes, tokens, session ids, flag values or document contents | Scrubbing function + tests | `audit.record` | Record with forbidden keys is scrubbed; contract test |
| INT-71 | Audit read requires `audit.read`; export is audited | SVC | `audit`, `administration` | Request without permission refused |

---

## 10. Cross-cutting database rules

| ID | Rule | Enforced by | Where |
|---|---|---|---|
| INT-72 | All timestamps are `timestamptz` and written from the server clock | DB type + SVC | all tables |
| INT-73 | Points are integers | DB type | scoring, challenges |
| INT-74 | No hard delete of historical records (`solves`, ledger, first bloods, submissions, registrations, audit, check-ins, results snapshots) | SVC + FK `RESTRICT` | all |
| INT-75 | Every event-scoped table has a non-null event scope (direct or via parent) | DB NOT NULL / FK | all event tables |
| INT-76 | A published/archived challenge cannot be deleted | SVC | `challenges` |
| INT-77 | Sessions expire and are purged | framework | session store |
| INT-78 | Database restore does not silently resurrect revoked tickets or consumed check-ins without a documented decision | POLICY | operations ([DATA_PROTECTION.md](../security/DATA_PROTECTION.md)) |
| INT-79 | A score adjustment exceeding 10% of the current leader's score, or made after results publication, requires a second authorised approver (`second_approver_id`) who is not the requester | SVC | `scoring.adjust_score` | Request without second approval refused; self-approval refused |
| INT-80 | Stale `SLOT_RESERVED` and `UNDER_REVIEW` registrations expire at `review_expires_at` (default submitted_at + 72 hours) and release their reserved slot atomically | Scheduled job + TX | `release_stale_reservations` | Expired application releases the slot once; capacity available again |
| INT-81 | An administrator extension of a review deadline is bounded to 48 hours, requires a reason, is audited and is allowed only once per registration | SVC + audit | `registrations.extend_review` | Longer or second extension refused; audit entry has reason |
| INT-82 | When an event reaches `ARCHIVED`, original challenge attachment files are removed from active storage and no publicly accessible copy remains (D-12) | SVC + storage job | `challenges.archive_event` | Archived event returns no attachment bytes; storage object absent |
| INT-83 | A competitor who opted out of public listing is absent from the public leaderboard and public solve feed, keeps score and internal ranking, and public ranks are consecutive over listed competitors only (D-13) | SVC | `leaderboard` | Opted-out user absent publicly; `internal_rank` unchanged; no rank gaps |
| INT-84 | Scoreboard freeze hides the live leaderboard and live solve feed from competitors and guests only; submissions remain accepted and scoring continues (D-14) | SVC | `leaderboard`, `submissions` | Submission during scoreboard freeze is processed normally; public read is hidden; admin live view available |
| INT-85 | Retention deletions follow D-15: identity documents event end + 14 days unless a dispute is open; submission attempts and check-in records event end + 90 days; truncated IP/security logs 30 days; registration identity data anonymized at event end + 1 year | Scheduled job + audit | `data_retention` | Deletion/anonymization job runs and is audited; open dispute suspends the affected deletion |

---

## 11. Transaction and locking summary

| Operation | Isolation / lock | Rules |
|---|---|---|
| Slot reservation | Single conditional `UPDATE` on allocation row (or `SELECT ... FOR UPDATE`) | INT-11, INT-17, INT-18 |
| Registration decision | `transaction.atomic()`, lock registration row, then allocation row | INT-19 to INT-23 |
| Limit change | Lock allocation row, validate against reserved | INT-13 |
| Flag submission | `transaction.atomic()`, unique solve constraint; optional challenge row lock taken by `submissions` through `challenges.lock_for_submission()`; conditional first-blood insert ordered by the partial unique index | INT-39 to INT-44 |
| Score adjustment | `transaction.atomic()`, insert ledger row in `scoring.adjust_score()`, then `leaderboard.refresh_entry()` by the calling workflow in the same transaction | INT-45 to INT-50 |
| Check-in | Single conditional update on ticket + partial unique success index | INT-64 to INT-66 |
| Publish results | `transaction.atomic()`, consistency check, insert snapshot, transition event | INT-49, INT-58, INT-59 |

**Isolation level:** PostgreSQL default `READ COMMITTED` with explicit row locking or conditional updates as above. Do not rely on `SERIALIZABLE` alone. Any lock timeout or deadlock on a critical path is retried only where the operation is safe to retry (slot reservation) or translated to a conflict response.

---

## 12. Reconciliation checks

A management command (proposed: `check_integrity`) reports, without changing data:

| Check | Source of truth | Derived value |
|---|---|---|
| Allocation counters | Count of holding registrations per event/university/audience | `university_allocations.*_reserved` |
| Competitor scores | Sum of `score_ledger_entries.points_delta` | `leaderboard_entries.total_score` |
| Solved counts | Count of `solves` | `leaderboard_entries.solved_count`, `challenges.solve_count` |
| First blood | Exactly one active first blood per solved challenge | `first_bloods` |
| Orphan checks | Every solve has a ledger entry; every award has a solve; every active ticket has an approved registration | cross-table queries |

A mismatch blocks results publication until resolved or explicitly overridden with an audit reason.

---

## Related documents

- [Database architecture](DATABASE_ARCHITECTURE.md)
- [Data dictionary](DATA_DICTIONARY.md)
- [Entity relationships](ENTITY_RELATIONSHIPS.md)
- [Security testing](../security/SECURITY_TESTING.md)
- [Scoring and first blood](../modules/SCORING_AND_FIRST_BLOOD.md)
