# Threat Model — KIUT Cyber CTF

Structured risk assessment: assets, actors, attack paths, impact, likelihood, risk level, designed controls and the tests that must prove them. Use it when designing or reviewing a feature.

**Status:** design-time threat model. Controls listed here are **designed**, not verified. A threat is mitigated only when the matching tests pass and manual review confirms the control. Risk ratings are estimates for prioritisation and are revised after review.

**Ratings:** Likelihood `L` low / `M` medium / `H` high · Impact `L` / `M` / `H` · Risk = combined priority `Low` / `Medium` / `High` / `Critical`. **Status:** `Designed` (control specified), `To verify` (test/review required before release), `Deferred` (live challenges excluded from the first release by D-09; future work). Decisions D-01 to D-15 are accepted; the controls below reflect them.

---

## 1. Assets

| ID | Asset | Why it matters | Impact if compromised |
|---|---|---|---|
| A1 | Secret flags and expected answers | They are the competition | Score inflation; result meaningless |
| A2 | Challenge descriptions, hints, attachments | Restricted content | Unfair advantage; challenge spoiled |
| A3 | Participant credentials and sessions | Account takeover | Impersonation; unfair play |
| A4 | Identity documents and personal data | Legal and ethical duty | Privacy harm to students |
| A5 | Score ledger and solves | The result | Invalid winners; disputes; reputational damage |
| A6 | University allocation and registration data | Fairness and capacity | Overselling; denied participation; dispute |
| A7 | Ticket references and check-in state | Venue control | Unauthorised entry; duplicate admission |
| A8 | Audit log | Accountability | Silent abuse; impossible investigation |
| A9 | Live challenge environments | Deliberately vulnerable | Lateral movement into the platform |
| A10 | Platform availability during the event | The competition itself | Lost play time; abandoned competition |

---

## 2. Actors

| Actor | Capability | Motivation |
|---|---|---|
| Anonymous visitor | Public pages, registration form | Curiosity, spam, scraping |
| Competitor (honest) | Approved participant, own account | Solve challenges |
| Competitor (cheating) | Approved participant, technical skill, HTTP client | Score without solving; read others' data; break the board |
| Guest | Approved spectator | Follow the event; possibly reach competitor data |
| Administrator (trusted) | Delegated permissions | Run the event |
| Administrator (careless) | Delegated permissions, low time | Mistakes under pressure |
| Administrator (malicious) | Delegated permissions | Favour a competitor; hide activity |
| Venue operator | Check-in only | Admit attendees |
| External attacker | Internet access | Defacement, data theft, disruption |
| Challenge author | Submits challenge content | Accidentally introduce a vulnerable file or leaky description |

---

## 3. Structured threat register

Columns: **ID** · **Threat** · **Asset** · **Attack path** · **Impact** · **Likelihood** · **Risk** · **Designed control / mitigation** · **Required tests** (from [SECURITY_TESTING.md](SECURITY_TESTING.md)).

### 3.1 Flag and challenge confidentiality

| ID | Threat | Asset | Attack path | Impact | L | Risk | Designed mitigation | Required tests |
|---|---|---|---|---|---|---|---|---|
| T1 | Flag read from an API response | A1 | Serialiser includes flag field | H | M | High | Separate `challenge_flags` table; no read serialiser for any role; field absent contract test; flag-write endpoint returns metadata only | FV, GI (flag key absent) |
| T2 | Flag inferred from frontend bundle | A1 | Flag shipped in client code | H | L | Medium | Flags never in frontend source or build output; review before release | FA / release review |
| T3 | Flag brute-forced | A1 | Short/predictable flag, unlimited attempts | H | M | High | Per-competitor/per-challenge rate limits backed by DB counters; attempt monitoring; author flag-complexity guidance; uniform responses | FV (rate limit, uniform response) |
| T4 | Challenge description read by a guest | A2 | Guest calls detail endpoint directly | M | M | High | Role-selected serialiser before serialisation; guest payload has no `description` key | GI |
| T5 | Attachment downloaded by guest or outsider | A2 | Guessed URL or public storage path | M | M | High | Private storage outside web root; authenticated delivery endpoint; generated opaque keys; no public path | FA, GI |
| T6 | Hint text exposed on activity feed | A2 | Feed includes challenge content | M | L | Medium | Feed carries name, category, time only | GI / LB contract |
| T7 | Leak through error message | A1, A2 | Validation error echoes expected value | H | L | Medium | Generic errors; flag values never in exceptions; scrubber | FV, API error tests |

### 3.2 Scoring integrity

| ID | Threat | Asset | Attack path | Impact | L | Risk | Designed mitigation | Required tests |
|---|---|---|---|---|---|---|---|---|
| T8 | Client-supplied points accepted | A5 | Naive serializer binds `points` | H | M | High | Strict allow-list; unknown fields rejected (`UNEXPECTED_FIELD`) | SI |
| T9 | Solve on behalf of another user | A5 | Client sends `user_id` | H | M | High | Identity from session; `user_id` rejected | SI, AZ |
| T10 | Duplicate scoring | A5 | Repeated correct submissions | H | M | High | DB unique `(challenge_id, user_id)` on `solves`; transactional insert; `ALREADY_SOLVED` | SI |
| T11 | Two first-blood winners | A5 | Read-then-write race | H | M | High | Conditional claim inside solve transaction; partial unique index on active `first_bloods` | SI (concurrency) |
| T12 | Score edited without trace | A5 | Direct model update by staff | H | L | High | Append-only ledger; no update/delete path; DB privilege recommendation; framework admin restricted | SI, AZ |
| T13 | Submission after deadline | A5 | Client keeps its countdown alive | M | M | High | Server time check in service at processing | FV |
| T14 | Solve of unavailable challenge | A2, A5 | Direct request with known slug | M | M | Medium | Availability guard; `404` for competitors | FV, GI |
| T15 | Rank manipulation | A5 | Client supplies rank or ordering | M | L | Medium | Rank computed from ledger + approved tie-break; no order/rank parameters accepted | LB, SI |

### 3.3 Access control

| ID | Threat | Asset | Attack path | Impact | L | Risk | Designed mitigation | Required tests |
|---|---|---|---|---|---|---|---|---|
| T16 | IDOR | A3, A4, A5 | `/api/v1/registrations/{id}` for another user | H | M | High | Object-level check in service; `404` for non-owners; no sequential public ids | AZ |
| T17 | Horizontal privilege escalation | A5, A4 | Competitor calls admin read endpoints | H | M | High | Function-level permission per view, default deny | AZ |
| T18 | Vertical escalation from guest | A2 | Guest calls submission/hint/attachment endpoints | H | M | High | Role check in service; guest isolation contract tests | GI |
| T19 | Self-granted admin permission | A8, A5 | User edits own permission row | H | L | High | `admin.manage` required; self-grant refused; audit | AZ |
| T20 | Hidden-but-callable endpoint | all | UI hides control | H | M | High | Backend is the boundary; every endpoint declares a permission class | AZ, GI |
| T21 | Mass assignment | A5, A3 | PATCH sets `status`, `role`, `points` | H | M | High | Explicit writable field allow-lists per serialiser; server-owned fields ignored/rejected | AZ, SI |

### 3.4 Authentication

| ID | Threat | Asset | Attack path | Impact | L | Risk | Designed mitigation | Required tests |
|---|---|---|---|---|---|---|---|---|
| T22 | Credential stuffing | A3 | Lists of leaked passwords | H | M | High | Argon2id; per-IP and per-account rate limits; temporary lockout; monitoring | AU |
| T23 | Session theft | A3 | Script access, network sniffing | H | M | High | `HttpOnly`, `Secure`, HTTPS, `SameSite`; limited session life | AU |
| T24 | CSRF on state change | A3, A5 | Cross-site forged request | H | M | High | CSRF token on state-changing requests; `SameSite`; exact CORS origin | AU, API tests |
| T25 | Login CSRF | A3 | Victim logged into attacker's account | M | L | Medium | CSRF protection on login | AU |
| T26 | Account enumeration | A3, A4 | Different responses for unknown emails | M | M | Medium | Uniform failure responses and comparable timing; identical reset response | AU |
| T27 | Recovery token abuse | A3 | Guessable or reusable token | H | L | Medium | ≥128-bit random token, hashed at rest, single use, short expiry | AU |
| T28 | Administrator account compromise | A5, A8 | Phished password | H | M | High | MFA required; rate limits; audit; revocation ability | AU |
| T29 | Session fixation | A3 | Attacker-set session id | H | L | Medium | Session key rotation on login | AU |
| T30 | Stale session after suspension | A3 | Suspended user keeps access | M | M | Medium | Sessions invalidated on state change; account state checked per request | AU, AZ |

### 3.5 Registration and capacity

| ID | Threat | Asset | Attack path | Impact | L | Risk | Designed mitigation | Required tests |
|---|---|---|---|---|---|---|---|---|
| T31 | Overselling a university | A6 | Concurrent registrations | H | M | High | Atomic conditional reservation + check constraint; concurrency test | RQ |
| T32 | Duplicate identity holding two seats | A6 | Two accounts, same registration number | M | M | Medium | Unique `(event, university, normalised registration number)` | RQ |
| T33 | Seat exhaustion by fake applications | A6 | Many applications, no review | M | M | Medium | 72-hour expiry window and automatic release (D-07), quick rejection path, rate limits, duplicate detection | RQ, fairness review |
| T34 | Unapproved user competing | A5 | Registration `UNDER_REVIEW` | H | M | High | Eligibility check in submission service | AZ, FV |
| T35 | Capacity counter drift | A6 | Bug or partial failure | M | L | Medium | Counter changed in same transaction; reconciliation check | RQ / consistency |
| T36 | Document upload abuse | A4 | Oversized or malicious file | M | M | Medium | Type/size/content validation; private storage; controlled viewing; audit | FA |

### 3.6 Tickets and check-in

| ID | Threat | Asset | Attack path | Impact | L | Risk | Designed mitigation | Required tests |
|---|---|---|---|---|---|---|---|---|
| T37 | Forged QR | A7 | Constructed payload | H | L | Medium | Opaque random reference; server-side resolution; optional HMAC | TK |
| T38 | Duplicate admission | A7 | Same ticket scanned twice / two operators | M | M | High | Conditional update + partial unique index on successful check-in | TK |
| T39 | Enumerating ticket references | A7 | Sequential ids | M | L | Medium | 128-bit random reference; no id-based operator lookup; rate limits | TK |
| T40 | Ticket for rejected registration | A7 | Stale ticket remains valid | H | L | Medium | Validity derived from registration status; revoked in same transaction | TK |
| T41 | Operator admits without a ticket | A7 | Manual override | M | L | Medium | No endpoint marks attendance without a valid reference; lookup only; audited | TK, AZ |
| T42 | Personal data in the QR | A4 | Developer includes name | M | L | Medium | Payload limited to reference (+ signature); review and test | TK |

### 3.7 Infrastructure and availability

| ID | Threat | Asset | Attack path | Impact | L | Risk | Designed mitigation | Required tests |
|---|---|---|---|---|---|---|---|---|
| T43 | Live challenge reaches the database | A9, A1, A5 | Target shares the network | H | L | High (deferred) | Live targets excluded from the first release (D-09); future deployment requires separate hosts, no shared credentials, no route to the database/internal services, resource/lifetime limits, separate threat model and security review | LC (once live targets exist) |
| T44 | Live challenge reaches another competitor | A9, A2 | Shared instance or flat network | H | L | High (deferred) | Live targets excluded from the first release (D-09); future per-competitor isolation where required; separate network; validated link-out | LC |
| T45 | Submission flood | A10 | Scripted traffic | M | M | Medium | Per-account and per-IP limits; proxy controls; attempt log | FV, AP |
| T46 | Spectator load takes down API | A10 | Polling storm | M | M | Medium | Pagination, short cache if needed, polling interval, proxy limits | AP / load test |
| T47 | Data loss during event | A5, A8 | No backup | H | L | High | PITR, pre-event export, tested restore | Operations check |
| T48 | Broken challenge blocks participants | A10 | Bug discovered mid-event | M | M | Medium | Fast unpublish path; announcement; audited correction | Admin workflow test |

### 3.8 Insider and process

| ID | Threat | Asset | Attack path | Impact | L | Risk | Designed mitigation | Required tests |
|---|---|---|---|---|---|---|---|---|
| T49 | Malicious administrator favours a competitor | A5, A8 | Unaudited score edit | H | L | High | Mandatory reasons; second authorised approval for adjustments over 10% of the current leader's score and after publication (D-10); append-only visible correction history; self-action prohibition; `audit.read` restricted to Super Administrator and Auditor | SI, AZ |
| T50 | Administrator reads documents out of scope | A4 | Broad access | M | L | Medium | `registration.review` only; document access audited | AZ, log review |
| T51 | Audit log tampering | A8 | Direct database access | H | L | Medium | Append-only discipline; restricted DB access; DB privilege recommendation; exports | Review / DB privilege check |
| T52 | Secrets committed | A3, A8 | Local settings file committed | H | L | High | Environment variables; review; secret scanning | AP / scanning |
| T53 | Debug page exposed | A1–A5 | `DEBUG=True` in shared environment | H | L | High | Explicit environment settings; release checklist | AP |
| T54 | Vulnerable dependency | A10, A3 | Unpinned/unpatched package | M | M | Medium | Pinned versions; scanning; review before event | AP / scanning |

---

## 4. Risk summary by level

| Risk level | Threats |
|---|---|
| High | T1, T3, T4, T5, T8, T9, T10, T11, T12, T13, T16, T17, T18, T19, T20, T21, T22, T23, T24, T28, T31, T34, T38, T43, T44, T47, T49, T52, T53 |
| Medium | T2, T6, T7, T14, T15, T25, T26, T27, T29, T30, T32, T33, T35, T36, T37, T39, T40, T41, T42, T45, T46, T48, T50, T51, T54 |

Every High-risk threat must have automated test coverage before the first event. Medium-risk threats need tests or a documented review item before the first event.

---

## 5. Highest-priority verification order

1. **Guest isolation:** T4, T5, T6, T18 (GI tests).
2. **Scoring integrity:** T8, T9, T10, T11, T12, T13, T14 (FV, SI tests).
3. **Authorization:** T16, T17, T19, T20, T21, T28, T30 (AZ, AU tests).
4. **Authentication/session:** T22, T23, T24, T25, T26, T27, T29 (AU tests).
5. **Capacity and eligibility:** T31, T32, T34, T35, T36 (RQ, FA tests).
6. **Tickets:** T37, T38, T39, T40, T41, T42 (TK tests).
7. **Live isolation:** T43, T44 — deferred; live targets are excluded from the first release (D-09) and require a separate design, threat model and security review (LC tests apply only then).

**Control status:** all controls above are `Designed` and `To verify` unless a matching test is recorded as passing in the implementation. None is claimed verified in this documentation task.

---

## 6. Mapping to OWASP API Security Top 10 (2023)

| OWASP category | Relevant threats |
|---|---|
| API1 Broken Object Level Authorization | T16, T9, T40 |
| API2 Broken Authentication | T22–T30 |
| API3 Broken Object Property Level Authorization | T1, T4, T8, T21 |
| API4 Unrestricted Resource Consumption | T3, T36, T45, T46 |
| API5 Broken Function Level Authorization | T17, T18, T19, T20 |
| API6 Unrestricted Access to Sensitive Business Flows | T31, T33, T37, T38 |
| API7 Server Side Request Forgery | no user-controlled server-side fetch is designed; any future live-target integration must not add one (deferred, D-09) |
| API8 Security Misconfiguration | T23, T52, T53 |
| API9 Improper Inventory Management | T10, T12, T20, API versioning |
| API10 Unsafe Consumption of APIs | optional integrations (email, future provisioner) must authenticate and validate responses |

Category names: OWASP API Security Top 10 — 2023 ([TECHNICAL_REFERENCES.md](../references/TECHNICAL_REFERENCES.md)).

---

## 7. Assumptions

| Assumption | If it is false |
|---|---|
| HTTPS is used for every non-local environment | Session and credential confidentiality fails; transport security becomes a blocker |
| The database is not reachable from the internet | Several access-control assumptions collapse |
| Live challenge targets are not deployed yet | Isolation risk is theoretical, not operational (T43/T44 blocked) |
| Administrators are a small, known group | Permission separation is still required; review effort is concentrated |
| The frontend origin is fixed and known | A permissive CORS policy would be needed, increasing exposure |
| The final flag format and length are set by challenge authors | Brute-force risk (T3) changes |

---

## Related documents

- [Security architecture](SECURITY_ARCHITECTURE.md)
- [Security boundaries](SECURITY_BOUNDARIES.md)
- [Access control](ACCESS_CONTROL.md)
- [Authentication design](AUTHENTICATION_DESIGN.md)
- [Authorization design](AUTHORIZATION_DESIGN.md)
- [Security testing](SECURITY_TESTING.md)
- [Known risks](../planning/KNOWN_RISKS.md)
