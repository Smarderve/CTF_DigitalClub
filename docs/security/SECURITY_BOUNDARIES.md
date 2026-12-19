# Security Boundaries — KIUT Cyber CTF

Where trust stops. Each boundary names what is inside, what is outside, what may cross, and which control enforces the crossing. [SYSTEM_ARCHITECTURE.md](../architecture/SYSTEM_ARCHITECTURE.md) §3 lists the boundaries at summary level; this document defines them precisely for design and review.

**Status:** approved design. Controls are **designed**, not verified. Verification happens in the implementation and tests ([SECURITY_TESTING.md](SECURITY_TESTING.md)). Accepted decisions D-01 to D-15 apply; live challenge boundaries B8–B9 are deferred because the first release is static-only (D-09).

---

## 1. Boundary map

```mermaid
flowchart TB
    subgraph UZ["Untrusted zone"]
        BR[Browser / any script in it]
        UPL[Uploaded files]
        QR[Photographed or shared QR codes]
        EXT[Other internet clients]
    end

    subgraph TZ["Trusted application zone"]
        PROXY[Reverse proxy<br/>TLS, request limits, coarse rate limit]
        API[Django API<br/>auth, authorization, services]
        WORKER[Celery worker<br/>if used]
    end

    subgraph DZ["Data zone"]
        DB[(PostgreSQL)]
        PRIV[(Private file storage)]
        SESS[(Session store)]
    end

    subgraph CZ["Challenge zone (hostile by definition)"]
        LIVE[Live challenge targets]
    end

    subgraph EZ["External services"]
        EMAIL[Email delivery]
        CACHE[(Redis, optional)]
    end

    BR -->|B1 HTTPS API calls| PROXY
    EXT -->|B1| PROXY
    PROXY -->|B2 validated request| API
    API -->|B3 SQL| DB
    API -->|B4 controlled stream| PRIV
    API -->|session| SESS
    WORKER --> DB
    UPL -->|B5 validated upload| API
    QR -->|B6 ticket reference| API
    API -->|B7 email, post-commit| EMAIL
    API -. optional .-> CACHE
    LIVE -. "B8 MUST NOT reach" .-> API
    LIVE -. "B8 MUST NOT reach" .-> DB
    LIVE -. "B8 MUST NOT reach" .-> PRIV
    BR -->|B9 direct connection to target only| LIVE
```

---

## 2. Boundary definitions

### B1 — Browser to API (untrusted input)

| Aspect | Rule |
|---|---|
| Inside | Django API behind the reverse proxy |
| Outside | Every browser, every HTTP client |
| What may cross | HTTPS JSON requests (multipart only for uploads) |
| Controls | TLS; authentication (session cookie or token); CSRF for cookie auth; CORS exact origin allow-list; request size limit; coarse rate limits at the proxy; input validation |
| Forbidden | Trusting any client-supplied identity, role, points, score, rank, solved state, timestamp, availability or permission |
| Enforced by | Middleware, DRF authentication, permission classes, serialiser allow-lists, services |
| Breach indicator | A request that sets a server-owned field; a guest receiving competitor content; a rate-limit bypass |

### B2 — Reverse proxy to application

| Aspect | Rule |
|---|---|
| Controls | Proxy passes only expected headers; `X-Forwarded-*` trusted only from the proxy; request body size cap; timeouts; coarse per-IP rate limits; host allow-list |
| Forbidden | Direct public exposure of the application port or database |

### B3 — Application to database

| Aspect | Rule |
|---|---|
| Inside | Domain services and the ORM |
| Outside | Database |
| Controls | Database not reachable from the internet; least-privilege database user; application is the only writer; transactions and constraints; migrations reviewed |
| Forbidden | A client reaching the database; another application sharing the database; direct SQL from unaudited paths |
| Note | The application database role should not have `UPDATE`/`DELETE` on append-only tables (audit, ledger, solves, first bloods) in production for defence in depth |

### B4 — Private file storage

| Aspect | Rule |
|---|---|
| Inside | Challenge attachments and identity documents |
| Outside | Public static files and web root |
| Controls | Private storage outside the public path; generated storage keys; authenticated download endpoint; type/size/content validation on upload; `Content-Disposition: attachment`; `no-store` for documents; per-access audit for documents |
| Forbidden | A direct URL serving a private file; client filename used as a path; serving uploaded content inline as HTML/script; storing documents and challenge files under the same prefix |
| Verified by | FA group tests (guest, competitor of another challenge, direct URL guess, path traversal filename) |

### B5 — Uploaded files

| Aspect | Rule |
|---|---|
| Inside | Validated, stored files |
| Outside | Applicant or author devices |
| Controls | Content-type detection from bytes; extension allow-list; size caps per kind; generated name; checksum; malware scan where available; treating challenge files as hostile (warning to competitors) |
| Forbidden | Executing uploaded content on the server; including uploaded content in API responses as HTML |

### B6 — Ticket QR and operator device

| Aspect | Rule |
|---|---|
| Inside | Ticket reference and check-in state |
| Outside | A printed/displayed QR code that can be copied or photographed |
| Controls | Opaque random reference (≥ 128 bits) + optional HMAC; server-side resolution and status check; operator authentication with `checkin.perform`; single-use conditional update; partial unique index; check-in recorded with operator and time |
| Forbidden | Personal data or trustable role claims in the QR payload; client-side validity decision; sequential ticket ids in QR; admitting without a valid reference |
| Accepted residual risk | A shared screenshot can be used once by whoever arrives first; mitigation is single use and identity check at the door where required |

### B7 — Email and optional cache

| Aspect | Rule |
|---|---|
| Controls | Email sent after commit; no password or flag in email; reset/verify links carry a single-use hashed token; provider credentials in environment variables; Redis holds only derived or short-lived data |
| Forbidden | Losing competition data if Redis is lost; sending secrets in notification text |

### B8 — Platform to live challenge environments (future, D-09)

| Aspect | Rule |
|---|---|
| Inside | API, database, session store, private files, other competitors' instances |
| Outside | Deliberately vulnerable targets |
| Controls (designed for the future integration) | Separate network segment with no route to platform data; no platform credentials or secrets in the target; per-instance isolation where required; provisioning through a narrow internal API if automated; lifecycle and resource limits; per-instance flags stored platform-side |
| Forbidden | Running a live target on the application host; one flat network shared by all targets and the platform; trusting a target's self-reported solve without platform flag validation |
| Status | Not implemented and not deployed in the first release (D-09 accepted: static only). LC tests apply only when live targets exist after a separate design, threat model and security review |

### B9 — Competitor browser to live target (deferred, D-09)

| Aspect | Rule |
|---|---|
| What may cross | Target connection traffic only, directly between the competitor and the target address |
| Forbidden | Proxying raw target traffic through the API origin (would mix hostile traffic with authenticated origin); exposing platform cookies or headers to the target (separate hostname is required) |

### B10 — Administrative surface

| Aspect | Rule |
|---|---|
| Inside | `/api/v1/admin/*` endpoints and the administrative UI |
| Outside | All non-administrator users and the internet |
| Controls | Explicit permission code per endpoint; eight role bundles with sensitive codes granted separately; MFA mandatory for every administrator; only Super Administrators grant/revoke roles; `audit.read` restricted to Super Administrator and Auditor; two-person approval for adjustments over 10% of the current leader's score and after publication; self-action prohibitions; audit on every privileged action; rate limits; confirmation + mandatory reason for destructive/fairness-affecting actions; no raw record editing; framework admin restricted and not the product surface |
| Forbidden | `is_staff` as a universal permission; hiding a UI control as the control; an admin endpoint without an explicit permission class |

### B11 — Logs, backups and exports

| Aspect | Rule |
|---|---|
| Controls | Logs filtered for secrets; audit scrubbing; backups encrypted and access-restricted; exports restricted to `audit.read` / `leaderboard.manage` and audited; no secrets in repository or CI logs |
| Forbidden | Flags, passwords, tokens, session ids or document contents in logs, audit entries, backups used for demos, or exports |

---

## 3. Secret data boundary

| Secret | Where it lives | Who/what can read it |
|---|---|---|
| Password hashes | `users.password_hash` | Password hasher only; never serialised |
| Session ids | Session store + `HttpOnly` cookie | Django session machinery |
| Reset / verification tokens | Hash in `account_tokens`; plaintext only in the email link | Token consumer service |
| Expected flags | `challenge_flags.value` | `challenges.match_flag()` and the flag-management service only |
| Identity document bytes | Private storage under document prefix | `registration.review` download endpoint; each access audited |
| Signing keys / `SECRET_KEY` | Environment variables | Application runtime |
| Ticket references | `tickets.reference` | Owner (own ticket), check-in operator via validation; treated as confidential, not as an identity proof |

Nothing in the right column can be exported by the API, included in an audit entry or written to a log.

---

## 4. Data-classification rules at boundaries

| Data class | May cross B1 to the client? | Conditions |
|---|---|---|
| Public | Yes | None |
| Authenticated (own) | Yes | Valid session; owner only |
| Competitor-only | Yes, to competitors | Approved registration + event state + challenge open + role-selected serialiser |
| Guest-only / public metadata | Yes, to guests | No description, hints, attachments, flag or submission endpoints |
| Administrator-only | Yes, to permitted staff | Permission code + MFA + audit for sensitive reads |
| Secret backend | **Never** | No serialiser, no log, no audit entry, no error detail |

---

## 5. Boundary review questions

Use these in design review and code review for every new endpoint or feature:

1. Which boundary does this feature cross, and what is on each side?
2. Who is the actor, and how is identity established without client input?
3. Which permission class protects the endpoint, and which object-level check protects each record?
4. Which state guard applies?
5. Which fields does this role receive, and which serialiser was chosen before serialisation?
6. Does this read or write a secret, and how is it kept inside the server?
7. What is logged or audited, and is anything forbidden included?
8. What happens under concurrency, and which transaction or constraint protects the invariant?
9. What is the failure behaviour if the check itself fails (fail closed)?
10. Which test proves the refusal (401/403/404 with no content)?

---

## 6. Controls designed vs controls verified

The controls in this document are **design decisions**. The platform is not claimed to be secure until:

- the matching tests in [SECURITY_TESTING.md](SECURITY_TESTING.md) pass in implementation;
- a manual review covers authentication, authorization, file handling and scoring before the first event;
- dependency and secret scanning run in the routine check.

A checklist item is marked verified only with evidence (a passing test name, a review record, a settings review note).

---

## Related documents

- [System architecture](../architecture/SYSTEM_ARCHITECTURE.md)
- [Security architecture](SECURITY_ARCHITECTURE.md)
- [Threat model](THREAT_MODEL.md)
- [Data protection](DATA_PROTECTION.md)
- [Integration architecture](../architecture/INTEGRATION_ARCHITECTURE.md)
