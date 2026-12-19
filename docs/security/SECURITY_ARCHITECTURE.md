# Security Architecture — KIUT Cyber CTF

The platform is security-sensitive: it holds participant accounts, identity documents, private challenge content, secret flags and the competition result itself. Security here is a correctness property, not a checklist.

---

## 1. Core stance

| # | Stance |
|---|---|
| S1 | **The backend is the only authority.** Every sensitive decision is made on the server. |
| S2 | **The frontend is untrusted input.** It is a client like any other. |
| S3 | **Deny by default.** A new endpoint is closed until it is given an explicit permission class. |
| S4 | **Fail closed.** An error in a security check must deny the request, not allow it. |
| S5 | **Least privilege for every role, including administrators.** |
| S6 | **Secrets never leave the server.** Flags, documents and credentials have no client representation. |
| S7 | **History cannot be rewritten.** Ledger, solves, decisions and audit entries are append-only. |

## 2. Control map

| Control | Where it is enforced | Document |
|---|---|---|
| Password hashing (Argon2id) | Django password hashers | [AUTHENTICATION.md](../modules/AUTHENTICATION.md) |
| Session authentication | DRF `SessionAuthentication` + Django server-side sessions; `HttpOnly`, `Secure`, `SameSite=Lax`; rotation on login/privilege change; idle/absolute expiry; CSRF on every state change (D-02 accepted) | [AUTHENTICATION.md](../modules/AUTHENTICATION.md) |
| CSRF | Django CSRF middleware + SPA token handling | [AUTHENTICATION.md](../modules/AUTHENTICATION.md) §5 |
| Login brute-force resistance | Account + IP counters in the database, proxy limits | [AUTHENTICATION.md](../modules/AUTHENTICATION.md) §7 |
| Function-level authorisation | DRF permission classes per view | [ACCESS_CONTROL.md](ACCESS_CONTROL.md) |
| Object-level authorisation | Service layer, before any write | [ACCESS_CONTROL.md](ACCESS_CONTROL.md) |
| Role-specific output | Serialiser selected by role | [API_ARCHITECTURE.md](../architecture/API_ARCHITECTURE.md) |
| Competition state guards | Event state machine consulted by services | [COMPETITION_LIFECYCLE.md](../product/COMPETITION_LIFECYCLE.md) |
| Flag confidentiality | Flag table isolation, no serialiser, no log | [SUBMISSION_AND_FLAG_VALIDATION.md](../modules/SUBMISSION_AND_FLAG_VALIDATION.md) |
| Submission abuse limits | Per-competitor counters and throttles | [SUBMISSION_AND_FLAG_VALIDATION.md](../modules/SUBMISSION_AND_FLAG_VALIDATION.md) §8 |
| Quota concurrency safety | Conditional update / row lock | [UNIVERSITY_ALLOCATIONS.md](../modules/UNIVERSITY_ALLOCATIONS.md) §4 |
| Score integrity | Transaction + unique constraints + ledger | [SCORING_AND_FIRST_BLOOD.md](../modules/SCORING_AND_FIRST_BLOOD.md) |
| File upload safety | Type/size validation, private storage, controlled delivery | §7 of this document |
| Ticket unforgeability | Opaque reference, optional HMAC, server validation | [TICKETS_AND_CHECK_IN.md](../modules/TICKETS_AND_CHECK_IN.md) |
| Audit trail | Shared audit service, append-only table | [ADMINISTRATION.md](../modules/ADMINISTRATION.md) §9 |
| Transport security | HTTPS, HSTS, secure cookies | §6 of this document |
| Dependency safety | Pinned versions, scanning, review | [SECURITY_TESTING.md](SECURITY_TESTING.md) |

## 3. Threat surface

```mermaid
flowchart TB
    subgraph Untrusted
        BR[Browser and any script in it]
        QRP[Photographed QR code]
        UPL[Uploaded files]
        TGT[Live challenge targets]
    end
    subgraph Trusted
        API[Django API]
        DB[(PostgreSQL)]
        PRIV[(Private files)]
    end
    BR -->|API calls| API
    QRP -->|ticket reference| API
    UPL -->|validated| PRIV
    API --> DB
    API --> PRIV
    TGT -.must not reach.-> API
    TGT -.must not reach.-> DB
```

The live challenge environment is the sharpest edge: a deliberately vulnerable target that can reach the API, the database or another competitor's instance would turn the competition into a breach. **Live challenges are not deployed in the first release (D-09 accepted: static only).** Any future live target must satisfy the isolation boundary in ADR-009 and pass a separate threat model and security review.

## 4. Authentication security summary

| Requirement | Detail |
|---|---|
| Hashing | Argon2id at OWASP minimums |
| Cookie flags | `HttpOnly`, `Secure`, `SameSite` (if cookie auth is approved) |
| CSRF | Enabled on all state-changing cookie-authenticated requests |
| Session rotation | On login |
| Session invalidation | On logout, password change, suspension |
| Recovery | Single-use, hashed, expiring token; uniform responses |
| Administrator MFA | Mandatory for every administrator account (D-02, D-10) |
| Enumeration | Identical responses for unknown accounts |
| Lockout | Temporary and self-expiring; never a permanent lock during an event |

## 5. Authorisation security summary

- **Function level:** every view declares who may call it. The default is deny.
- **Object level:** every write checks that the actor may act on that specific object.
- **Field level:** the serialiser is chosen by role before serialisation.
- **State level:** the event state and challenge availability are checked in the service.
- **No client identifiers for ownership:** the path or session determines the subject; a user id in the body is rejected.

See [ACCESS_CONTROL.md](ACCESS_CONTROL.md).

## 6. Transport and headers

| Control | Requirement |
|---|---|
| HTTPS | Required in every non-local environment; HTTP redirects |
| HSTS | Enabled with a long max-age once HTTPS is confirmed working |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` / frame ancestors | Deny framing of authenticated pages, especially the check-in screen |
| `Referrer-Policy` | `strict-origin-when-cross-origin` or stricter |
| Content Security Policy | Restrictive; no inline script for the SPA build |
| CORS | Allow-list of the exact frontend origin(s); no wildcard with credentials |
| Cookies | `Secure`, `HttpOnly` for the session cookie |

## 7. File upload and delivery

| Control | Requirement |
|---|---|
| Type validation | Check actual content, not only the extension or the client-supplied content type |
| Size limits | Per file kind and per request |
| Naming | Generate the storage name; never use a client path |
| Storage location | Outside the web root; not reachable by a static file server |
| Delivery | Authenticated endpoint that re-checks role, registration, event state and challenge availability |
| Identity documents | Separate storage prefix from challenge files; restricted to `registration.review` |
| Malware risk | Treat uploaded files as hostile. A downloadable challenge binary is a legitimate risk, so label it and keep it private. Scanning is recommended where available. |
| Serving | `Content-Disposition: attachment` for challenge files; no inline rendering of user content |

## 8. Error handling and information disclosure

| Rule | Detail |
|---|---|
| Generic 500 | No stack trace, no framework debug page in production |
| Consistent 404/403 policy | Use `404` where revealing existence is itself sensitive (unavailable challenge, other users' objects) |
| No internal identifiers | Do not return database ids where a public reference exists |
| No timing oracle on flags | Constant-time comparison where practical |
| Verbose logging kept server-side | Logs are not exposed through the API |

## 9. Rate limiting and resource protection

| Layer | Control |
|---|---|
| Reverse proxy | Coarse per-IP limits, request body size cap, connection limits |
| Application | Per-account, per-resource counters for login, recovery, submission, ticket validation |
| DRF throttles | First layer for general endpoints |
| Pagination | Page size caps on every list endpoint |
| Uploads | Size limits and a per-event quota |

DRF throttling is explicitly not a complete defence. Its cache operations are non-atomic, so concurrent requests can exceed the configured rate, and it does not protect against a distributed attack.

## 10. Audit and monitoring

| Event category | Recorded |
|---|---|
| Authentication | Successful login, failed login, lockout, recovery request, MFA failure |
| Registration | Submission, verification, decision, cancellation, expiry |
| Competition | State transition, challenge publish/unpublish, flag change, availability change |
| Scoring | Award, correction, reversal, first-blood promotion |
| Access | Administrative read of identity documents, export of results |
| Ticketing | Issue, revoke, reissue, check-in, failed validation |
| Administration | Permission grants and revocations |

Never recorded: passwords, hashes, session identifiers, tokens, flag values, document contents.

## 11. Backups and recovery as a security control

A competition result that cannot be recovered is a security failure for the organisers. Requirements are in [DATA_PROTECTION.md](DATA_PROTECTION.md): point-in-time recovery, a pre-event export, a tested restore, and a documented decision about ticket state after a restore.

## 12. Security of the development process

- No secrets in the repository; environment variables only.
- Dependency versions pinned; scanning in the routine check.
- A security review before the first live event.
- Security tests are part of "done" for the affected feature.
- Debug mode off in any shared environment.

## 13. Known residual risks

| Risk | Status |
|---|---|
| Challenges are intentionally vulnerable | Static only in the first release (D-09); live targets are deferred and must meet the ADR-009 isolation boundary |
| Flag brute force on a short flag | Mitigated by rate limits and monitoring, not eliminated |
| A shared ticket QR can be photographed | Accepted; single use plus optional identity check at the door |
| A compromised administrator session is powerful | Limited by permission separation, MFA, rate limits and audit |
| A participant can share challenge content with another participant | Accepted for a CTF; detection through monitoring, not prevention |

## Related documents

- [Threat model](THREAT_MODEL.md) — structured risk register with required tests
- [Authentication design](AUTHENTICATION_DESIGN.md)
- [Authorization design](AUTHORIZATION_DESIGN.md)
- [Security boundaries](SECURITY_BOUNDARIES.md)
- [Access control](ACCESS_CONTROL.md)
- [Data protection](DATA_PROTECTION.md)
- [Security testing](SECURITY_TESTING.md)
- [Technical references](../references/TECHNICAL_REFERENCES.md)
- [ADR-003 Authentication](../decisions/ADR-003-AUTHENTICATION.md) · [ADR-010 Admin permissions](../decisions/ADR-010-ADMIN-PERMISSIONS.md)
