# Known Risks — KIUT Cyber CTF

Risks that can stop the project or damage a competition. Each risk has an owner role to assign and a trigger to watch. This file is reviewed at each milestone in [ROADMAP.md](ROADMAP.md) and before each event.

**Scoring:** Likelihood and Impact are High, Medium or Low. They are estimates and are revised as the project moves.

**Status note (2026-12-15):** decisions D-01 to D-15 are accepted; the mitigation for each decision-dependent risk is now part of the baseline. Remaining risks are implementation, operational and external risks (legal review, load, backups, venue).

---

## 1. Summary

| ID | Risk | Likelihood | Impact | Primary mitigation |
|---|---|---|---|---|
| R-01 | Approved decisions are not implemented consistently | Medium | High | Accepted baseline in [DECISION_REGISTER.md](DECISION_REGISTER.md); [DECISION_FINALIZATION_REPORT.md](../reviews/DECISION_FINALIZATION_REPORT.md); review checks |
| R-02 | Quota over-allocation under concurrent registrations | Medium | High | Atomic reservation; concurrency tests |
| R-03 | Wrong first blood under simultaneous correct solves | Medium | High | Single transaction and unique constraint; concurrency tests |
| R-04 | Double scoring for one challenge | Low | High | Database uniqueness constraint on solve |
| R-05 | Guest reaches competitor content or flags | Medium | High | Backend authorisation; guest isolation tests |
| R-06 | Score or flag trusted from the client | Medium | High | Backend-only scoring; reject unknown fields; SI tests |
| R-07 | Live challenge breaks out into the main system | Low | High | Live targets excluded from the first release (D-09); isolation boundary for future |
| R-08 | Malicious or oversized upload | Medium | Medium | Type, size and content checks; private storage; controlled download |
| R-09 | Stale applications hold seats while real applicants are refused | Low | Medium | 72-hour expiry job and release rules (D-07) implemented and tested |
| R-10 | Competition phase slips | Medium | High | Phase exit criteria; scope excludes live targets, paid hints, SSE/WebSockets |
| R-11 | Personal data over-collected or kept too long | Medium | Medium | D-05 reduced fields and D-15 retention; deletion jobs; legal review before launch |
| R-12 | Live update load slows the leaderboard | Medium | Medium | Polling defaults and backoff (D-08); caching; load measurement |
| R-13 | Venue network or device failure at check-in | Medium | Medium | Fallback list of approved attendees; test on real devices |
| R-14 | Email delivery fails (verification, recovery, decisions) | Medium | Medium | Retry, admin resend or manual activation path, delivery monitoring |
| R-15 | Secret flags leak through logs, errors or attachments | Low | High | No flags in logs or responses; review tests; no flags in audit entries |
| R-16 | Licence not chosen for the repository | Medium | Low | Owner decides a licence before public use |
| R-17 | Data loss during the event | Low | High | Backup schedule and a restore test before the event |
| R-18 | Administrator performs a wrong score change | Medium | Medium | Adjustment workflow with reason, audit and second approval (D-10); no ledger overwrite |
| R-19 | Privacy/data-protection non-compliance (Tanzania) | Medium | High | Legal review before collecting personal data or launching; D-15 retention; privacy notice |

---

## 2. Detail

### R-01 — Implementation drifts from the accepted baseline

**Why it matters:** all 15 decisions are accepted (see [DECISION_REGISTER.md](DECISION_REGISTER.md)). The risk is now that code or later edits reverse a decision (for example reintroducing CTFd, paid hints, JWT in the browser, live targets or removed registration fields).

**Mitigation:** the baseline and finalization report record the accepted rules; tests cover the accepted behaviour (registration fields, session/CSRF, scoring formula, tie-break, role bundles, reissue order, retention); ADR status changes need owner approval.

**Trigger:** code or a document contradicts an accepted decision.

---

### R-02 — Quota over-allocation

**Why it matters:** two people applying for the last KIUT seat at the same moment can both be told they have a seat unless reservation is atomic.

**Mitigation:** one conditional update or row lock per reservation, inside a transaction; the reserved count is stored on the allocation row; RQ tests use parallel transactions to prove the limit holds. Expiry release (D-07) uses the same atomic pattern.

**Trigger:** any test shows `occupied > limit`.

---

### R-03 — First blood assigned twice or to the wrong solver

**Mitigation:** first blood is claimed inside the same transaction that creates the solve, with a partial unique index on active first bloods. Concurrent correct submissions are tested.

**Trigger:** two solves carry first blood for one challenge, or first blood is missing for a solved challenge.

---

### R-04 — A competitor scores twice for one challenge

**Mitigation:** unique constraint on competitor and challenge in the solve table; the submission pipeline checks the existing solve before awarding.

**Trigger:** ledger sums show two awards for the same competitor and challenge without an administrative adjustment reason.

---

### R-05 — Guest reaches protected content

**Mitigation:** object-level and role checks on every competitor endpoint; guest isolation tests (GI group); the guest challenge serializer lists public fields only. Guests are also refused hints (D-06) and original attachments (D-12). Hiding buttons is never the control.

**Trigger:** a GI test fails, or a review finds a competitor endpoint without a role check.

---

### R-06 — Client data is trusted

**Mitigation:** serializers whitelist fields; the view sets competitor, timestamp, score and status; unknown fields such as `points`, `score`, `rank` and `solved` are rejected or ignored; SI tests cover a tampered request body.

**Trigger:** an API accepts a value that the client should not set.

---

### R-07 — Live challenge affects the main system

**Mitigation:** live targets are excluded from the first release (D-09): only static challenges are deployed. Any future live deployment must meet the ADR-009 boundary (separate hosts, no route to the database or internal services, no shared credentials, resource limits, separate threat model and security review).

**Trigger:** a live target is deployed on the application host, or on the same network as the database, or in the first release at all.

---

### R-08 — Malicious or oversized upload

**Mitigation:** allow-list of types, size limits per upload kind, content checks, storage outside the web root, random stored names, download by controlled endpoint with authorisation, `Content-Disposition: attachment` for challenge files, and no execution of uploaded content.

**Trigger:** an upload of a disallowed type succeeds, or a stored file is reachable by a direct URL.

---

### R-09 — Stale applications hold seats

**Mitigation:** D-07 defines the 72-hour review window, automatic expiry job, immediate release on cancellation/rejection, and the audited 48-hour extension. Tests cover expiry releasing capacity.

**Trigger:** a seat is held by an application past the review window that has not been extended with a reason.

---

### R-10 — Schedule slip

**Mitigation:** phase exit criteria keep the critical path clear; the [ROADMAP.md](ROADMAP.md) lists what is out of scope for the first release (live challenges, paid hints, SSE/WebSockets). If time is short, reduce scope only with the owner's decision recorded in the register.

**Trigger:** a phase misses its exit criteria while later phases are already started.

---

### R-11 — Personal data exposure

**Mitigation:** collect only the D-05 reduced fields; documents only when the event requires them; private storage with access limited to `registration.review`; D-15 retention (documents 14 days after the event unless a dispute is open); deletion jobs; no personal data in logs; D-13 public fields; legal review before launch.

**Trigger:** a document is reachable without review permission, or personal data appears in a log or public response, or data is retained past its D-15 period without an open dispute.

---

### R-12 — Live update load

**Mitigation:** polling with the D-08 defaults and backoff; cache leaderboard responses briefly; measure before considering SSE; the API shape stays the same when moving to SSE.

**Trigger:** leaderboard response time exceeds the PR-01 target during a load test.

---

### R-13 — Check-in failure at the venue

**Mitigation:** check-in works on phone and laptop browsers; the operator can reach the ticket validation endpoint on the venue network; test in advance; keep an authorised manual fallback list for the event lead. The fallback is recorded as an administrative action with a reason.

**Trigger:** the check-in page cannot reach the API on the venue network, or a device cannot scan QR codes.

---

### R-14 — Email delivery failure

**Mitigation:** retry failed sends; log the failure without message secrets; an administrator can resend a verification or recovery message; if email stays down, an administrator with `participant.manage` can confirm a verification after identity check, with an audit entry.

**Trigger:** verification or recovery messages do not arrive within the expected time.

---

### R-15 — Flag leak

**Mitigation:** flags live only in the server database and are never serialised; logs and error responses omit flags; audit entries omit flags; the challenge serializer has no flag field; the review checks API responses for flag patterns.

**Trigger:** any response, log line or repository file contains a real event flag.

---

### R-16 — Licence undecided

**Why it matters:** the repository will be public. Without a licence, default copyright applies and others may not reuse it.

**Mitigation:** the owner chooses a licence and adds a `LICENSE` file. This is not a technical decision.

**Trigger:** the repository is opened for outside contribution without a licence.

---

### R-17 — Data loss during the event

**Mitigation:** database backup before the event and during active competition at an agreed interval; a restore is tested in Phase 11; the audit and score ledger are append-only, so a restore cannot silently change history without a visible gap; after a restore, re-apply outstanding D-15 deletions.

**Trigger:** no successful restore test before the event.

---

### R-18 — Wrong administrative score change

**Mitigation:** the adjustment workflow requires a reason, shows previous and new values, appends a correction entry instead of editing the ledger, and requires a second authorised approval above 10% of the current leader's score and after publication (D-10); the requester cannot approve their own request. All adjustments are in the audit log.

**Trigger:** a ledger row is edited or deleted, or an adjustment has no reason or approval.

---

### R-19 — Privacy/data-protection non-compliance

**Why it matters:** the platform collects personal data and possibly identity documents in Tanzania. D-15 records retention periods but is **not** legally validated.

**Mitigation:** complete a Tanzanian privacy and data-protection review before collecting personal data or launching; publish the privacy notice with retention periods before registration opens; restrict and audit document access; keep document contents out of logs; backup expiry cycle and restore re-application of deletions.

**Trigger:** personal data is collected or the platform launches before the legal review is complete.

---

## 3. Review log

Record each risk review here.

| Date | Reviewer | Risk IDs changed | Notes |
|---|---|---|---|
| 2026-12-15 | Documentation finalization | R-01, R-07, R-09, R-11, R-12, R-18, R-19 | D-01 to D-15 accepted; added R-19 (legal/privacy review) |
