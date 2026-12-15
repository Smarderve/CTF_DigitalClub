# Threat Model — KIUT Cyber CTF

Actors, assets, threats and mitigations. Use it when you design a feature, to ask "what does this open?"

---

## 1. Assets

| # | Asset | Why it matters | Impact if compromised |
|---|---|---|---|
| A1 | Secret flags and expected answers | They are the competition | Inflation of scores; the result becomes meaningless |
| A2 | Challenge descriptions, hints, attachments | Restricted content | Unfair advantage; the challenge is spoiled |
| A3 | Participant credentials and sessions | Account takeover | Identity impersonation, unfair play |
| A4 | Identity documents and personal data | Legal and ethical duty | Privacy harm to students |
| A5 | Score ledger and solves | The result | Invalid winners; disputes; reputational damage |
| A6 | University allocation and registration data | Fairness and capacity | Overselling; denied participation; dispute |
| A7 | Ticket references and check-in state | Venue control | Unauthorised entry; duplicate admission |
| A8 | Audit log | Accountability | Silent abuse; inability to investigate |
| A9 | Live challenge environments | Deliberately vulnerable | Lateral movement into the platform |
| A10 | Platform availability during the event | The competition itself | Lost play time; abandoned competition |

## 2. Actors

| Actor | Capability | Motivation |
|---|---|---|
| **Anonymous visitor** | Public pages, registration form | Curiosity, spam, scraping |
| **Competitor (honest)** | Approved participant, own account | Solve challenges |
| **Competitor (cheating)** | Approved participant, technical skill, HTTP client | Score without solving; see others' data; break the board |
| **Guest** | Approved spectator | Follow the event; possibly escalate to competitor data |
| **Administrator (trusted)** | Delegated permissions | Run the event |
| **Administrator (careless)** | Delegated permissions, low time | Mistakes under pressure |
| **Administrator (malicious)** | Delegated permissions | Favour a competitor; hide activity |
| **Venue operator** | Check-in only | Admit attendees |
| **External attacker** | Internet access | Defacement, data theft, disruption |
| **Challenge author** | Submits challenge content | Accidentally introduce a vulnerable file or a leaky description |

## 3. Threat table

### 3.1 Flag and challenge confidentiality

| ID | Threat | Path | Mitigation |
|---|---|---|---|
| T1 | Flag read from an API response | Serialiser includes the flag field | Flags in their own table; no read serialiser for any role; contract test asserts the field is absent |
| T2 | Flag inferred from a frontend bundle | Flag shipped in client code | Flags never in frontend source or build output; review before release |
| T3 | Flag brute-forced | Short or predictable flag, unlimited attempts | Rate limits, per-challenge attempt counters, monitoring, flag complexity guidance for authors |
| T4 | Challenge description read by a guest | Guest calls the detail endpoint directly | Role-selected serialiser; guest payload contains no description field |
| T5 | Attachment downloaded by a guest or an outsider | Guessed URL, public storage path | Private storage outside the web root; authenticated delivery endpoint; opaque storage keys |
| T6 | Hint text exposed on the public activity feed | Feed includes challenge content | Feed carries names and times only |
| T7 | Leak through an error message | Validation error echoes the expected value | Generic errors; no flag values in exceptions |

### 3.2 Scoring integrity

| ID | Threat | Path | Mitigation |
|---|---|---|---|
| T8 | Client-supplied points accepted | Naive serializer binds `points` | Strict input allow-list; unknown fields rejected |
| T9 | Solve on behalf of another user | Client sends `user_id` | Identity from session; `user_id` rejected |
| T10 | Duplicate scoring | Repeated correct submissions | Unique (challenge, user); transactional insert |
| T11 | Two first-blood winners | Read-then-write race | Conditional claim inside the transaction |
| T12 | Score edited without trace | Direct model update by staff | Append-only ledger; no update path; framework admin restricted |
| T13 | Submission after the deadline | Client keeps its countdown alive | Server time check at the service layer |
| T14 | Solve of an unavailable challenge | Direct request with a known id | Availability guard; `404` for competitors |
| T15 | Rank manipulation | Client supplies a rank | Rank computed from the ledger and the approved tie-break rule |

### 3.3 Access control

| ID | Threat | Path | Mitigation |
|---|---|---|---|
| T16 | Insecure direct object reference | `/api/v1/registrations/123` for another user | Object-level check; `404` for non-owners |
| T17 | Horizontal privilege escalation | Competitor uses admin read endpoints | Function-level permission per view |
| T18 | Vertical escalation from guest | Guest calls submission or hint endpoints | Role check at the service; tested explicitly |
| T19 | Self-granted admin permission | User edits their own permission row | `admin.manage` required; no self-grant; audit |
| T20 | Hidden-but-callable endpoint | UI hides the control | Backend is the boundary; every endpoint has a permission class |
| T21 | Mass assignment | PATCH sets `status`, `role`, `points` | Explicit writable field allow-lists per serialiser |

### 3.4 Authentication

| ID | Threat | Path | Mitigation |
|---|---|---|---|
| T22 | Credential stuffing | Lists of leaked passwords | Argon2id, rate limits, lockout, monitoring |
| T23 | Session theft | Script access, network sniffing | `HttpOnly`, `Secure`, HTTPS, short session life |
| T24 | CSRF on a state change | Cross-site forged request | CSRF token, `SameSite`, origin checks |
| T25 | Login CSRF | Victim logged into the attacker's account | CSRF protection on login |
| T26 | Account enumeration | Different responses for unknown emails | Uniform responses, comparable timing |
| T27 | Recovery token abuse | Guessable or reusable token | Long random token, hashed at rest, single use, short expiry |
| T28 | Administrator account compromise | Phished password | MFA, rate limits, audit, revocation ability |
| T29 | Session fixation | Attacker-set session id | Session rotation on login |
| T30 | Stale session after suspension | Suspended user keeps access | Sessions invalidated on state change |

### 3.5 Registration and capacity

| ID | Threat | Path | Mitigation |
|---|---|---|---|
| T31 | Overselling a university | Concurrent registrations | Atomic conditional reservation; concurrency test |
| T32 | Duplicate identity holding two seats | Two accounts, same registration number | Unique (event, university, registration number) |
| T33 | Seat exhaustion by fake applications | Many applications, no review | Expiry window, quick rejection, rate limits, duplicate detection |
| T34 | Unapproved user competing | Registration `UNDER_REVIEW` | Eligibility check in the submission service |
| T35 | Capacity counter drift | Bug or partial failure | Counter derived from registrations and reconciliable; check in the administration view |
| T36 | Document upload abuse | Oversized or malicious file | Type and size limits, private storage, controlled viewing |

### 3.6 Tickets and check-in

| ID | Threat | Path | Mitigation |
|---|---|---|---|
| T37 | Forged QR | Constructed payload | Opaque reference; server-side resolution; optional HMAC |
| T38 | Duplicate admission | Same ticket scanned twice | Conditional update; partial unique index |
| T39 | Enumerating ticket references | Sequential ids | Long random reference; no id-based operator lookup |
| T40 | Ticket for a rejected registration | Stale ticket remains valid | Ticket validity derived from registration status; revoked on rejection |
| T41 | Operator admits without a ticket | Manual override | Manual admission needs `checkin.perform` and is audited |
| T42 | Personal data in the QR | Developer includes the name | Payload limited to the reference; review and test |

### 3.7 Infrastructure and availability

| ID | Threat | Path | Mitigation |
|---|---|---|---|
| T43 | Live challenge reaches the database | Target shares the network | Network isolation; documented as a future requirement (D-09) |
| T44 | Live challenge reaches another competitor | Shared instance or flat network | Per-competitor isolation where required |
| T45 | Denial of service by submission flood | Scripted traffic | Per-account and per-IP limits, proxy controls |
| T46 | Spectator load takes down the API | Polling storm | Cached leaderboard payload, pagination, polling intervals |
| T47 | Data loss during the event | No backup | PITR, pre-event export, tested restore |
| T48 | Broken challenge blocks participants | Bug discovered mid-event | Fast unpublish path, announcement, audited correction |

### 3.8 Insider and process

| ID | Threat | Path | Mitigation |
|---|---|---|---|
| T49 | Malicious administrator favours a competitor | Unaudited score edit | Mandatory reasons, two-person threshold, visible correction history |
| T50 | Administrator reads documents out of scope | Broad access | `registration.review` only, access audited |
| T51 | Audit log tampering | Direct database access | Append-only discipline; database access restricted; export copies |
| T52 | Secrets committed to the repository | Local settings file | Environment variables, review, scanning |
| T53 | Debug page exposed | `DEBUG=True` in a shared environment | Explicit environment settings; release checklist |
| T54 | Vulnerable dependency | Unpinned or unpatched package | Pinned versions, scanning, review before the event |

## 4. Highest-priority threats

These must have test coverage before the first event (see [SECURITY_TESTING.md](SECURITY_TESTING.md)):

1. T1, T4, T5, T6 — guest isolation of challenge content and flags.
2. T8, T9, T10, T11, T12 — scoring integrity.
3. T16, T17, T18, T19 — authorisation boundaries.
4. T22, T23, T24 — authentication and session protection.
5. T31, T34 — capacity and eligibility.
6. T37, T38, T40 — ticket correctness.
7. T43, T44 — live challenge isolation, once implemented.

## 5. Assumptions

| Assumption | If it is false |
|---|---|
| HTTPS is used for every non-local environment | Session and credential confidentiality fails; transport security becomes a blocker |
| The database is not reachable from the internet | Several access-control assumptions collapse |
| Live challenge targets are not yet deployed | Isolation risk is currently theoretical, not operational |
| Administrators are a small, known group | Permission separation is still required, but review effort can be concentrated |
| The frontend origin is fixed and known | A permissive CORS policy would be required, increasing exposure |

## Related documents

- [Security architecture](SECURITY_ARCHITECTURE.md)
- [Access control](ACCESS_CONTROL.md)
- [Security testing](SECURITY_TESTING.md)
- [Known risks](../planning/KNOWN_RISKS.md)
