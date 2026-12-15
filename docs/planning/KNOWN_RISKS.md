# Known Risks — KIUT Cyber CTF

Risks that can stop the project or damage a competition. Each risk has an owner role to assign and a trigger to watch. This file is reviewed at each milestone in [ROADMAP.md](ROADMAP.md) and before each event.

**Scoring:** Likelihood and Impact are High, Medium or Low. They are estimates and are revised as the project moves.

---

## 1. Summary

| ID | Risk | Likelihood | Impact | Primary mitigation |
|---|---|---|---|---|
| R-01 | Open decisions block the build | High | High | Close D-01, D-02, D-05, D-10 before Phase 1–3; keep the register current |
| R-02 | Quota over-allocation under concurrent registrations | Medium | High | Atomic reservation; concurrency tests |
| R-03 | Wrong first blood under simultaneous correct solves | Medium | High | Single transaction and unique constraint; concurrency tests |
| R-04 | Double scoring for one challenge | Low | High | Database uniqueness constraint on solve |
| R-05 | Guest reaches competitor content or flags | Medium | High | Backend authorisation; guest isolation tests |
| R-06 | Score or flag trusted from the client | Medium | High | Backend-only scoring; reject unknown fields; SI tests |
| R-07 | Live challenge breaks out into the main system | Medium | High | Network isolation; D-09 gate before any live deployment |
| R-08 | Malicious or oversized upload | Medium | Medium | Type, size and content checks; private storage; controlled download |
| R-09 | Stale applications hold seats while real applicants are refused | Medium | Medium | Expiry and release rules (D-07); review queue discipline |
| R-10 | Competition phase slips | Medium | High | Phase exit criteria; drop non-essential scope per the roadmap |
| R-11 | Personal data over-collected or kept too long | Medium | Medium | Minimal field list (D-05); retention rules in DATA_PROTECTION.md |
| R-12 | Live update load slows the leaderboard | Medium | Medium | Polling intervals, caching, measurement before SSE or WebSockets (D-08) |
| R-13 | Venue network or device failure at check-in | Medium | Medium | Fallback list of approved attendees for authorised operators; test on real devices |
| R-14 | Email delivery fails (verification, recovery, decisions) | Medium | Medium | Retry, admin resend or manual activation path, delivery monitoring |
| R-15 | Secret flags leak through logs, errors or attachments | Low | High | No flags in logs or responses; review tests; no flags in audit entries |
| R-16 | Licence not chosen for the repository | Medium | Low | Owner decides a licence before public use |
| R-17 | Data loss during the event | Low | High | Backup schedule and a restore test before the event |
| R-18 | Administrator performs a wrong score change | Medium | Medium | Adjustment workflow with reason and audit; no ledger overwrite |

---

## 2. Detail

### R-01 — Open decisions block the build

**Why it matters:** 15 decisions are open (see [DECISION_REGISTER.md](DECISION_REGISTER.md) and [OWNER_DECISIONS.md](OWNER_DECISIONS.md)). Phase 1 needs D-01 and D-02; Phase 3 needs D-05 and D-07; Phase 6 needs D-03; Phase 7 needs D-04, D-08 and D-13; Phase 8 needs D-11; Phase 9 needs D-10.

**Mitigation:** owner reviews the decision register before Phase 1 starts. Agents build around open decisions only where the documentation says the design allows it. An agent never closes a decision.

**Trigger:** a phase starts while its blocking decision is still `Open`.

---

### R-02 — Quota over-allocation

**Why it matters:** two people applying for the last KIUT seat at the same moment can both be told they have a seat unless reservation is atomic.

**Mitigation:** one conditional update or row lock per reservation, inside a transaction; the reserved count is stored on the allocation row; RQ tests use parallel transactions to prove the limit holds.

**Trigger:** any test shows `occupied > limit`.

---

### R-03 — First blood assigned twice or to the wrong solver

**Mitigation:** first blood is claimed inside the same transaction that creates the solve, with a unique constraint on the challenge's first-blood record. Concurrent correct submissions are tested.

**Trigger:** two solves carry first blood for one challenge, or first blood is missing for a solved challenge.

---

### R-04 — A competitor scores twice for one challenge

**Mitigation:** unique constraint on competitor and challenge in the solve table; the submission pipeline checks the existing solve before awarding.

**Trigger:** ledger sums show two awards for the same competitor and challenge without an administrative adjustment reason.

---

### R-05 — Guest reaches protected content

**Mitigation:** object-level and role checks on every competitor endpoint; guest isolation tests (GI group); the guest challenge serializer lists public fields only. Hiding buttons is never the control.

**Trigger:** a GI test fails, or a review finds a competitor endpoint without a role check.

---

### R-06 — Client data is trusted

**Mitigation:** serializers whitelist fields; the view sets competitor, timestamp, score and status; unknown fields such as `points`, `score`, `rank` and `solved` are rejected or ignored; SI tests cover a tampered request body.

**Trigger:** an API accepts a value that the client should not set.

---

### R-07 — Live challenge affects the main system

**Mitigation:** live challenges are an integration point and are not deployed until D-09 is confirmed. When built: separate hosts, separate network segment, no route to the database or internal services, and resource limits. LC tests apply only then.

**Trigger:** a live target is deployed on the application host, or on the same network as the database.

---

### R-08 — Malicious or oversized upload

**Mitigation:** allow-list of types, size limits per upload kind, content checks, storage outside the web root, random stored names, download by controlled endpoint with authorisation, `Content-Disposition: attachment` for challenge files, and no execution of uploaded content.

**Trigger:** an upload of a disallowed type succeeds, or a stored file is reachable by a direct URL.

---

### R-09 — Stale applications hold seats

**Mitigation:** D-07 defines cancellation, release and expiry. Until it is confirmed, the review queue is cleared manually and administrators can reject stale applications. Pending decision: whether expiry is automatic.

**Trigger:** a seat is held by an application with no review activity for longer than the agreed window.

---

### R-10 — Schedule slip

**Mitigation:** phase exit criteria keep the critical path clear; the [ROADMAP.md](ROADMAP.md) lists what is out of scope for the first release. If time is short, reduce scope (for example live challenges or dynamic scoring first event) only with the owner's decision recorded in the register.

**Trigger:** a phase misses its exit criteria while later phases are already started.

---

### R-11 — Personal data exposure

**Mitigation:** collect only confirmed fields (D-05); documents in private storage with access limited to review permission; retention rules in [DATA_PROTECTION.md](../security/DATA_PROTECTION.md); no personal data in logs; minimal public fields (D-13).

**Trigger:** a document is reachable without review permission, or personal data appears in a log or public response.

---

### R-12 — Live update load

**Mitigation:** poll with a sensible interval; cache leaderboard responses briefly; measure before changing the transport; the API shape stays the same when moving from polling to SSE or WebSocket.

**Trigger:** leaderboard response time exceeds the PR-01 target during a load test.

---

### R-13 — Check-in failure at the venue

**Mitigation:** check-in works on phone and laptop browsers; the operator can reach the ticket validation endpoint on the venue network; test in advance; keep an authorised manual fallback list for the event lead. The fallback is recorded as an administrative action with a reason.

**Trigger:** the check-in page cannot reach the API on the venue network, or a device cannot scan QR codes.

---

### R-14 — Email delivery failure

**Mitigation:** retry failed sends; log the failure without message secrets; an administrator can resend a verification or recovery message; if email stays down, an administrator can confirm a verification after identity check, with an audit entry.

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

**Mitigation:** database backup before the event and during active competition at an agreed interval; a restore is tested in Phase 11; the audit and score ledger are append-only, so a restore cannot silently change history without a visible gap.

**Trigger:** no successful restore test before the event.

---

### R-18 — Wrong administrative score change

**Mitigation:** the adjustment workflow requires a reason, shows previous and new values, and appends a correction entry instead of editing the ledger. The leaderboard rebuilds from the corrected ledger. All adjustments are in the audit log.

**Trigger:** a ledger row is edited or deleted, or an adjustment has no reason.

---

## 3. Review log

Record each risk review here.

| Date | Reviewer | Risk IDs changed | Notes |
|---|---|---|---|
| (none yet) | | | |
