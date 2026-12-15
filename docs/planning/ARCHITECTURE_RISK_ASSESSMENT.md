# Architecture Risk Assessment — KIUT Cyber CTF

Risk register for the proposed architecture, produced in Task 03. Each risk has a likelihood and impact rating, a resulting severity, a mitigation already present in the design, and a note on whether the project owner must approve anything.

**Scale:** likelihood and impact are `Low`, `Medium`, `High`. Severity combines them (`Critical`, `High`, `Medium`, `Low`). Ratings are judgments from the documentation review, not measurements; no prototype exists. A risk is not included to inflate the list — each entry has a concrete failure mode and an owner or a design response.

**Related:** [ARCHITECTURE_REVIEW.md](ARCHITECTURE_REVIEW.md) · [ARCHITECTURE_BASELINE.md](../architecture/ARCHITECTURE_BASELINE.md) · [THREAT_MODEL.md](../security/THREAT_MODEL.md) (threats T1–T54) · [DATA_INTEGRITY_RULES.md](../database/DATA_INTEGRITY_RULES.md)

---

## 1. Priority summary

| Priority | Risk IDs |
|---|---|
| Critical | None that remains unmitigated in the design; AR-01, AR-02 and AR-03 would be Critical if their mitigation were dropped |
| High | AR-01, AR-02, AR-03, AR-04, AR-05, AR-06, AR-07, AR-08, AR-09, AR-10, AR-11, AR-15 |
| Medium | AR-12, AR-13, AR-14, AR-16, AR-17, AR-18, AR-19, AR-20 |
| Low | AR-21, AR-22, AR-23 |

**Owner decisions that gate several risks:** D-01 (engine), D-02 (authentication), D-03 (dynamic scoring), D-04 (tie-break), D-09 (live challenges), D-10 (admin roles), D-11 (ticket reissue), D-15 (retention).

---

## 2. Risk register

### 2.1 Scoring and results integrity

| ID | Risk | Component | Likelihood | Impact | Severity | Mitigation in the design | Owner approval needed |
|---|---|---|---|---|---|---|---|
| AR-01 | Two concurrent correct submissions for the same challenge by one competitor both award points (duplicate points). | `submissions`, `scoring`, `leaderboard` | Low | High | High | DB unique `(challenge_id, user_id)` on solves; `record_valid_solve()` creates the solve inside the submission transaction; `AlreadySolved` rolls back the losing transaction; attempt recorded as `DUPLICATE`; retry of the same HTTP request cannot post a second award. Tested by the SI group. | No |
| AR-02 | Two concurrent correct submissions by different competitors both become first blood, or first blood is lost. | `scoring` | Low | High | High | Partial unique index on active `first_bloods(challenge_id)` where `voided_at IS NULL`; conditional claim inside the transaction; optional challenge row lock taken by `submissions` via `challenges.lock_for_submission()`; voided history keeps one active row. | No |
| AR-03 | A projection or admin correction path forgets to refresh the leaderboard, or scoring imports leaderboard/challenges and reintroduces a cycle. | `scoring`, `leaderboard`, `administration`, `challenges` | Medium | High | High | Closed list of three ledger-mutating callers (`submissions`, administration adjustment workflow, hint-cost path) in `MODULE_DEPENDENCIES.md` §2.1; ledger append-only; consistency check rebuilds totals before publication; import linter planned (`allow`/`forbid` contracts). | No |
| AR-04 | An administrator inflates, deflates or self-adjusts scores, or edits history to hide a correction. | `scoring`, `administration` | Medium | High | High | `scoring.adjust_score` validates reason, non-zero delta, not-self, threshold second approver; ledger append-only with no update/delete route (DB privilege recommendation); audit entry in the same transaction; before/after totals from the ledger, never from the request; results check. The two-person threshold value and the role model still need D-10 approval. | **Yes — D-10** (roles and approval threshold) |
| AR-05 | Dynamic scoring changes the value of earlier solves, so scores shown during the event differ from published results and participants dispute them. | `scoring` | Medium | High | High | Each solve freezes the points awarded and the scoring context in the append-only ledger; formula changes apply to future solves only; retroactive revaluation is a separate audited ledger operation; the model is the recommended option under D-03. Undecided until D-03. | **Yes — D-03** |
| AR-06 | Tie-break rules are not deterministic or are changed after the event, and two competitors dispute the ranking. | `leaderboard` | Medium | Medium | High | Ranking inputs (total, solved count, last scoring time) are fixed and stored; tie-break is isolated as one rule; the recommendation (earlier time reaching final score) awaits D-04. Until then it must not be presented as confirmed. | **Yes — D-04** |
| AR-07 | A player or guest retrieves flags or challenge material through a direct API request or a permissive serializer. | `challenges`, `submissions`, API layer | Low | High | High | Separate public challenge shape; permission classes for guest/competitor/admin; submission endpoint requires approved competitor; flags stored hashed/compared server-side and never serialized; attempt values truncated/hashed; allowed-field validation rejects extra fields; guest isolation tests required. | No |
| AR-08 | A guest or unapproved user submits a flag or uses hint/attachment endpoints directly. | `submissions`, `challenges` | Low | High | High | Service guard checks account state, `registrations.role_for_event` and `APPROVED`; event state check; all three checks run in the submission transaction, not only in the UI. | No |
| AR-09 | Leaderboard projection diverges from the ledger after a crash, partial failure or manual database edit. | `leaderboard` | Medium | Medium | High | Projection is rebuildable; `run_consistency_check` compares totals before results publication; mismatch blocks publication until resolved or audited override; rebuild command planned; `scoring` owns the ledger. | No |
| AR-10 | Scoring values are wrong because a strategy has an off-by-one in `solve_count_before` or invalid parameters (for example an unsorted decay or negative value). | `scoring` | Medium | High | High | Strategy is pure and unit-tested per formula; parameters validated and stored as JSON on `ScoringRule`; result clamped to `[minimum_points, base]`; value computed from the solve count before the new solve; `scoring` receives a validated DTO. | No (model details under D-03) |

### 2.2 Registration, allocation and access

| ID | Risk | Component | Likelihood | Impact | Severity | Mitigation in the design | Owner approval needed |
|---|---|---|---|---|---|---|---|
| AR-11 | University quota is bypassed by concurrent registrations, a lowered limit, or a manual/duplicate path (oversell). | `registrations`, `universities` | Medium | High | High | Atomic conditional `UPDATE ... WHERE reserved < limit` under `READ COMMITTED`, limit check in the same statement; check constraint `reserved <= limit` as backstop; allocation-row lock for decisions and limit changes; lowering below reserved is refused unless forced with an audited reason; one registration per email per event. Tested with two concurrent requests. | No |
| AR-12 | Account takeover or account duplication through anonymous registration with an existing email. | `registrations`, `accounts` | Medium | High | Medium | Fixed in review F-07: anonymous request with an existing account email returns `409 EMAIL_ACCOUNT_EXISTS`; login + session required; email verification controls activation; rate limiting on registration and login. Residual risk: shared inboxes; handled by verification and manual review. | No |
| AR-13 | Registration approval or cancellation leaves the ticket, slot and account state inconsistent (for example an approved registration with no ticket, or an unverified account silently active). | `registrations`, `accounts` | Low | Medium | Medium | Decision, ticket issue, slot release and revocation in one transaction (INT-22, INT-23); approval does not bypass email verification (F-06); notifications queued after commit; concurrency on one registration resolved by row lock and `ALREADY_DECIDED`. | No |
| AR-14 | The event runs before a stale-reservation or cancellation policy exists; seats stay locked by abandoned applications and the venue has empty places. | `registrations`, `universities` | Medium | Medium | Medium | Reservation happens up front; rejection/cancellation release is defined. Expiry of stale `SLOT_RESERVED` and the review SLA are open (D-07); the implementation must not invent a timer. | **Yes — D-07** |
| AR-15 | Database restore during the event resurrects a revoked ticket or a consumed check-in, allowing double entry or refusal of a legitimately paid attendee. | `registrations`, operations | Low | High | High | INT-78: restore must not silently resurrect revoked tickets or used check-ins without a documented decision; backup/PITR procedure and restore test required before the first event; recovery procedure states how attendance is re-verified after a restore. | **Yes — operational approval of the recovery rule** (see AR-16) |
| AR-16 | No tested backup/restore, or loss of the database during the event destroys the result. | Database, operations | Medium | High | High | PITR for the live event; pre-event and post-event logical exports; encrypted backups; restore test before the first event stated as a requirement in `DATA_PROTECTION.md` §7. This is an operations obligation; at least one person must own it and run it. | **Yes — who owns the restore test and recovery decisions** |

### 2.3 Tickets, check-in and files

| ID | Risk | Component | Likelihood | Impact | Severity | Mitigation in the design | Owner approval needed |
|---|---|---|---|---|---|---|---|
| AR-17 | A ticket is checked in twice, or a ticket for a rejected/cancelled registration is admitted. | `registrations` | Low | Medium | Medium | Ticket valid only for an `APPROVED` registration; single conditional update + partial unique index on successful check-ins; refusal recorded; revocation in the same transaction as status change; operator authenticated with check-in permission. | No |
| AR-18 | A leaked or copied QR image is used by another person before the owner. | `tickets`, venue operations | Medium | Medium | Medium | Ticket reference random and unguessable; revocation/reissue; at the door the operator checks the registration name/ID against the displayed ticket, not only the scan result; used-ticket reissue is refused unless D-11 allows it. This is a bearer-token limitation, not fully solvable in software. | **Yes — D-11** (reissue after use) |
| AR-19 | Ticket reissue or a mistyped status breaks the partial unique index or leaves two active tickets. | `registrations` | Low | Medium | Low | Revoke old ticket before inserting the replacement in the same transaction (INT-67, F-09); DB partial unique index on active tickets is the backstop; `INVALID` is not stored, so it cannot enter the active set. | No |
| AR-20 | Uploaded attachments (challenge files or identity documents) are exposed through a public URL, path traversal or direct storage access. | `challenges`, `registrations`, storage | Low | High | Medium | Private storage outside the web root; generated storage keys; access through authenticated endpoints with permission checks; content type validation; no public bucket; documents limited to `registration.review` and audited download; `SECURITY_BOUNDARIES.md` defines the secret boundary. Retention rule for documents awaits D-15; public archive option is D-12. | **Yes — D-12, D-15** |

### 2.4 Administrative, audit and operational

| ID | Risk | Component | Likelihood | Impact | Severity | Mitigation in the design | Owner approval needed |
|---|---|---|---|---|---|---|---|
| AR-21 | An over-privileged administrator account performs destructive or unfair actions; a single compromised admin takes the event down. | `accounts`, `administration`, `audit` | Medium | High | Medium | Deny-by-default permission checks; 20 permission codes with object and state guards; not-self and threshold rules; every privileged action audited in the same transaction; session security controls (D-02); recommend admin MFA and separate accounts per role. The role-bundle mapping awaits D-10. | **Yes — D-10** (role bundles and threshold) |
| AR-22 | Audit log is incomplete, altered or leaks secrets, so an incident cannot be reconstructed or the log itself becomes a data leak. | `audit` | Medium | Medium | Medium | Append-only audit, same-transaction requirement for privileged actions, scrubbing of passwords/hashes/tokens/flag values/document contents, restricted `audit.read`, export audited; DB privilege recommendation against UPDATE/DELETE. | No |
| AR-23 | Event-day performance failure: too many polling clients, slow leaderboard queries or a DB connection bottleneck make the site unavailable. | API, PostgreSQL, frontend | Medium | High | Medium | Simple read paths and listed indexes; leaderboard served from projection, not recomputed per request; polling interval with backoff; optional Redis cache only if measured; no heavy synchronous work in the request path (notifications queued after commit). No load test exists; this stays a risk until measured on a prototype. | No (D-08 if transport changes) |
| AR-24 | Email delivery failure (SMTP outage, provider throttle) blocks verification and notifications during registration or the event. | accounts, integrations | Medium | Medium | Medium | Verification resend with rate limit; admin force-activate path with audit; notifications queued and retryable; the platform must state clearly that manual identity verification at the desk does not depend on email. Provider choice is an implementation detail; no owner decision needed. | No (owner may need to choose the sender domain/provider before the event) |
| AR-25 | Session or CSRF misconfiguration under token/cookie choice exposes accounts or administrative actions. | `accounts`, frontend | Medium | High | Medium | Recommended session cookie with `HttpOnly`, `Secure`, `SameSite`, CSRF token on state-changing requests, session rotation on login/privilege change, idle/absolute expiry, revocation on password change; token choice alternative documented. Undecided until D-02. | **Yes — D-02** |
| AR-26 | Live challenge environments expose the main application network or allow lateral movement to the database. | Live challenges, infrastructure | Medium | High | Medium | Boundary documented in ADR-009: live targets never share credentials or network with the main app, and interaction is limited to validated connection details/link-out; no deployment design until D-09. If live challenges are in the first event, D-09 becomes a blocker. | **Yes — D-09** |
| AR-27 | The team cannot maintain the platform because business rules leak into views/serializers or modules become entangled after the first deadline. | Codebase | Medium | Medium | Medium | Service-layer ownership table; module dependency rules with forbidden edges; import linter planned; "one rule, one owner" tests; thin views; documentation-first change rule in `AGENTS.md`. | No |
| AR-28 | Personal data or identity documents are kept longer than necessary, or a deletion request cannot be honoured. | `registrations`, `accounts`, storage, operations | Medium | Medium | Medium | Data protection rules: private document storage, minimal collection, access audited, deletion after the review window proposed, participant rights process documented, truncated IP logs; backup deletion caveat recorded. Retention periods await D-15 and D-05 (which fields). | **Yes — D-15** (and D-05) |
| AR-29 | The competition runs without an explicit freeze or public-display rule, so participants see incomplete or private information (or expected freeze does not happen). | `leaderboard`, `events` | Medium | Medium | Medium | Freeze is optional per FR-EVENT-05; public fields are separated from private fields; freeze behaviour is recorded as D-14 and display as D-13; until decided, defaults must be chosen explicitly by the owner, not assumed by a developer. | **Yes — D-13, D-14** |
| AR-30 | Migrating to a different engine (CTFd) or a different authentication scheme after development starts would be an expensive rewrite. | Whole architecture | Low–Medium | High | Medium | Engine choice is D-01 and matches the requirements (custom registration, guest restrictions, quota model); auth is isolated behind the auth layer/session service so D-02 changes the credential transport, not the permission model. Both should be confirmed before Phase 1 code starts. | **Yes — D-01, D-02** |

---

## 3. Risks by owner decision

| Decision | Risks whose mitigation depends on it |
|---|---|
| D-01 CTF engine | AR-30 |
| D-02 Authentication | AR-25, AR-30 |
| D-03 Dynamic scoring | AR-05, AR-10 |
| D-04 Tie-break | AR-06 |
| D-05 Registration fields | AR-28 (and AR-12 scope) |
| D-06 Hint costs | scoring entries for hints (ledger path already designed) |
| D-07 Cancellation/expiry | AR-14 |
| D-08 Real-time transport | AR-23 (polling load) |
| D-09 Live challenges | AR-26 |
| D-10 Admin roles | AR-04, AR-21 |
| D-11 Ticket reissue | AR-18 |
| D-12 Attachment retention | AR-20 |
| D-13 Public display | AR-29 |
| D-14 Scoreboard freeze | AR-29 |
| D-15 Retention periods | AR-20, AR-28 |

---

## 4. Risks that remain after all decisions

These are residual and must be accepted by the owner or handled by operations:

1. **Bearer QR codes** (AR-18) can be shared before first use. Software reduces the window (revocation, quick check-in) but does not eliminate it. The venue check of the holder's identity is the real control.
2. **Event-day load** (AR-23) is unmeasured until a prototype is load-tested. The design gives a straightforward scale path (cache/projection read, optional Redis, separate DB resources), but the risk stays Medium until measured.
3. **Single-team operation** (AR-16, AR-24): one database, one venue process and one email provider are single points of failure for a club event. Mitigate with a tested restore, a documented manual fallback at the desk, and a second person trained on recovery.
4. **Live challenges** (AR-26) are out of the safe boundary until D-09 is approved and a separate network design exists.

---

## 5. Review and update rule

- Re-rate risks when the architecture changes or a prototype exists. Load-related ratings (AR-23) must be revisited after a prototype test, not kept as guesses.
- Add new risks to this file with the next unused `AR-xx` ID; do not renumber existing IDs.
- The companion threat register [THREAT_MODEL.md](../security/THREAT_MODEL.md) (T1–T54) covers attacker techniques; this file covers architecture and project risks. Use the threat ID in a mitigation description when they overlap.
