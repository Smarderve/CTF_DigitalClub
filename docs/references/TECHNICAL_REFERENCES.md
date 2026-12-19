# Technical References — KIUT Cyber CTF

Official primary sources used to validate the recommendations in this documentation. Each entry says what the source supports in this project. Claims in the documentation that depend on a source are listed in §8.

References were checked on 2026-12-14. A source can change; if a claim here conflicts with the current source, follow the current source and update this file.

The project does not copy code or text from these sources. They justify technical choices only.

---

## 1. Django

| Topic | Source | Used for |
|---|---|---|
| Cross Site Request Forgery protection | https://docs.djangoproject.com/en/stable/howto/csrf/ | CSRF token handling for cookie-authenticated requests ([AUTHENTICATION.md](../modules/AUTHENTICATION.md), [API_ARCHITECTURE.md](../architecture/API_ARCHITECTURE.md)) |
| Sessions | https://docs.djangoproject.com/en/stable/topics/http/sessions/ | Server-side session storage and invalidation ([AUTHENTICATION.md](../modules/AUTHENTICATION.md)) |
| Password management and hashers | https://docs.djangoproject.com/en/stable/topics/auth/passwords/ | Argon2id hasher configuration, password validation and rehash on login ([AUTHENTICATION.md](../modules/AUTHENTICATION.md)) |
| Settings reference | https://docs.djangoproject.com/en/stable/ref/settings/ | Security settings: `SESSION_COOKIE_HTTPONLY`, `SESSION_COOKIE_SECURE`, `SESSION_COOKIE_SAMESITE`, `CSRF_COOKIE_SECURE`, `SECURE_*`, `PASSWORD_HASHERS` |
| Security in Django | https://docs.djangoproject.com/en/stable/topics/security/ | General backend security controls ([SECURITY_ARCHITECTURE.md](../security/SECURITY_ARCHITECTURE.md)) |
| Database transactions | https://docs.djangoproject.com/en/stable/topics/db/transactions/ | `atomic()` blocks for flag validation, solve creation and first blood ([SCORING_AND_FIRST_BLOOD.md](../modules/SCORING_AND_FIRST_BLOOD.md)) |
| QuerySet locking | https://docs.djangoproject.com/en/stable/ref/models/querysets/#select-for-update | `select_for_update()` for slot reservation ([UNIVERSITY_ALLOCATIONS.md](../modules/UNIVERSITY_ALLOCATIONS.md)) |

---

## 2. Django REST Framework

| Topic | Source | Used for |
|---|---|---|
| Authentication | https://www.django-rest-framework.org/api-guide/authentication/ | `SessionAuthentication` for the accepted D-02 design (Django server-side sessions with CSRF) |
| Permissions | https://www.django-rest-framework.org/api-guide/permissions/ | Permission classes and object-level checks ([ACCESS_CONTROL.md](../security/ACCESS_CONTROL.md)) |
| Throttling | https://www.django-rest-framework.org/api-guide/throttling/ | Rate limiting as a first layer; its limits are documented in §8 |
| Versioning | https://www.django-rest-framework.org/api-guide/versioning/ | `/api/v1/` versioning ([API_ARCHITECTURE.md](../architecture/API_ARCHITECTURE.md)) |
| Serializers | https://www.django-rest-framework.org/api-guide/serializers/ | Field whitelisting and rejection of client-supplied scoring fields ([SUBMISSION_AND_FLAG_VALIDATION.md](../modules/SUBMISSION_AND_FLAG_VALIDATION.md)) |
| Exception handling | https://www.django-rest-framework.org/api-guide/exceptions/ | The error response envelope without internal detail |

---

## 3. PostgreSQL

| Topic | Source | Used for |
|---|---|---|
| Constraints | https://www.postgresql.org/docs/current/ddl-constraints.html | Unique constraints for solves, tickets and first blood; foreign keys ([DATABASE_DESIGN.md](../architecture/DATABASE_DESIGN.md)) |
| Transaction isolation | https://www.postgresql.org/docs/current/transaction-iso.html | Why read-then-write is unsafe for slot reservation and how row locks and conditional updates behave under concurrency |
| Indexes | https://www.postgresql.org/docs/current/indexes.html | Index plan for leaderboard, submissions and registrations ([DATABASE_DESIGN.md](../architecture/DATABASE_DESIGN.md)) |
| Data types | https://www.postgresql.org/docs/current/datatype.html | Timestamps with time zone, integer types for scores and counts |

---

## 4. OWASP

| Topic | Source | Used for |
|---|---|---|
| OWASP API Security Top 10 — 2023 | https://owasp.org/API-Security/editions/2023/en/0x11-t10 | API threat categories in [THREAT_MODEL.md](../security/THREAT_MODEL.md) and [SECURITY_ARCHITECTURE.md](../security/SECURITY_ARCHITECTURE.md) |
| Password Storage Cheat Sheet | https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html | Argon2id parameters ([AUTHENTICATION.md](../modules/AUTHENTICATION.md)) |
| Django REST Framework Cheat Sheet | https://cheatsheetseries.owasp.org/cheatsheets/Django_REST_Framework_Cheat_Sheet.html | DRF-specific security checklist |
| Authentication Cheat Sheet | https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html | Login, account recovery and lockout requirements |
| Session Management Cheat Sheet | https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html | Cookie attributes and session lifecycle |
| Authorization Cheat Sheet | https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html | Server-side function-level and object-level authorisation ([ACCESS_CONTROL.md](../security/ACCESS_CONTROL.md)) |
| File Upload Cheat Sheet | https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html | Upload allow-lists, size limits, storage and delivery ([DATA_PROTECTION.md](../security/DATA_PROTECTION.md)) |
| Cross Site Scripting Prevention Cheat Sheet | https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html | Output handling in the React client and in challenge descriptions |

### OWASP API Security Top 10 — 2023 categories

The category names used in [THREAT_MODEL.md](../security/THREAT_MODEL.md):

- API1:2023 Broken Object Level Authorization
- API2:2023 Broken Authentication
- API3:2023 Broken Object Property Level Authorization
- API4:2023 Unrestricted Resource Consumption
- API5:2023 Broken Function Level Authorization
- API6:2023 Unrestricted Access to Sensitive Business Flows
- API7:2023 Server Side Request Forgery
- API8:2023 Security Misconfiguration
- API9:2023 Improper Inventory Management
- API10:2023 Unsafe Consumption of APIs

---

## 5. React

| Topic | Source | Used for |
|---|---|---|
| React documentation | https://react.dev/ | Component structure, state and effects for the frontend ([FRONTEND_ARCHITECTURE.md](../architecture/FRONTEND_ARCHITECTURE.md)) |
| TypeScript with React | https://react.dev/learn/typescript | Typed props and API response types |
| Managing state | https://react.dev/learn/managing-state | Server state versus UI state; why permissions and scores are not derived on the client |

The frontend architecture describes responsibilities and constraints. It does not prescribe a styling library or a state library; that choice belongs to the frontend implementation phase.

---

## 6. Reference CTF platforms

These are studied for expected competitor and spectator features only. Their interfaces and code are not copied. CTFd is **not** used: D-01 accepted a custom Django CTF engine as the single source of truth.

| Platform | Source | Used for |
|---|---|---|
| CTFd | https://docs.ctfd.io/ | Feature baseline only; not integrated or deployed (D-01 accepted) |
| CTFd source project | https://github.com/CTFd/CTFd | Historical reference for familiar competition features; not copied and not a dependency (D-01, D-03 accepted) |

Hack The Box, TryHackMe and CTFzone are named in the project brief as experience references. No technical claim in this documentation depends on their implementation.

---

## 7. Optional infrastructure

These technologies are recommendations, not required dependencies. They are added only when a phase needs them.

| Technology | Source | Intended use |
|---|---|---|
| Redis | https://redis.io/docs/latest/ | Shared cache and short-lived state if needed ([SYSTEM_ARCHITECTURE.md](../architecture/SYSTEM_ARCHITECTURE.md)) |
| Celery | https://docs.celeryq.dev/en/stable/ | Background tasks such as email sending and expiry jobs |

The Celery and Redis documentation approve no specific security control; any use of Redis for shared limits or state must be reviewed against the backend-only authority principle. A database-backed mechanism is preferred for anything that must be exact, such as slot reservation and first blood.

---

## 8. Claims backed by sources

| Claim in the documentation | Source |
|---|---|
| Argon2id minimum parameters `m=19456` (19 MiB), `t=2`, `p=1` | OWASP Password Storage Cheat Sheet |
| DRF throttling is not a security defence against brute force or denial of service, and its own cache operations are non-atomic | DRF throttling documentation; OWASP DRF Cheat Sheet |
| Session cookies should be `HttpOnly`, `Secure` and set with an appropriate `SameSite` value (`SameSite=Lax`, D-02 accepted) | OWASP Session Management Cheat Sheet; Django settings reference |
| Cookie-authenticated state-changing requests need CSRF protection | Django CSRF documentation |
| Row locks (`SELECT FOR UPDATE`) or conditional updates are needed when a check and a write must be atomic | PostgreSQL transaction isolation documentation; Django transactions and `select_for_update()` documentation |
| Database unique constraints enforce one solve per competitor and challenge and one check-in per ticket | PostgreSQL constraints documentation |
| Object-level and function-level authorisation are separate failures, API1 and API5 | OWASP API Security Top 10 — 2023 |
| Uploads need allow-listed types, size limits, storage outside the web root and controlled delivery | OWASP File Upload Cheat Sheet |
| `Secure` cookies and `SameSite` reduce cross-site cookie leakage | OWASP Session Management Cheat Sheet |

Record any new source here when a document relies on it. Do not add a source that was not read.
