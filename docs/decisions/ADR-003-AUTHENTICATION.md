# ADR-003 — Authentication Method

| Field | Value |
|---|---|
| ADR number | 003 |
| Title | Authentication method: session cookie versus token |
| Status | **Accepted** — approved by the project owner as decision **D-02** on 2026-12-15 |
| Date | 2026-12-15 |
| Decision owner | Project owner |
| Related | [Authentication design](../security/AUTHENTICATION_DESIGN.md), [Authentication module](../modules/AUTHENTICATION.md), [Decision register](../planning/DECISION_REGISTER.md) D-02 |

---

## Context

The application is a standalone React + TypeScript single-page application served to browsers, talking to a Django + DRF backend over `/api/v1/`. Users are competitors, guests and administrators. Administrators hold elevated permissions. Authentication must support login, logout, session expiry, password change, account recovery, administrator MFA and immediate access revocation. There is no SSO and no dependency on KIUT Digital Club accounts.

The transport was an open decision (D-02) and is now approved.

## Options considered

### A. Secure session cookie

| Aspect | Detail |
|---|---|
| How | Django server-side session; browser stores an opaque session id in an `HttpOnly`, `Secure`, `SameSite` cookie |
| CSRF | Token required on state-changing requests; login also CSRF protected |
| XSS exposure | JavaScript cannot read the session cookie; an XSS bug can still act with the session while the tab is open |
| Expiry / logout | Server-side session deletion; absolute and idle expiry; rotation on login and privilege change |
| Recovery | Independent of the transport (single-use token) |
| Admin MFA | Partial login until second factor verified; mandatory for every administrator |
| Future integrations | Browser-first. Non-browser clients would need a separate mechanism later |
| Complexity | Low: Django session and CSRF middleware are mature and well documented |

### B. Token authentication

| Aspect | Detail |
|---|---|
| How | Opaque token or signed token (for example JWT) sent in `Authorization` |
| CSRF | Not needed for header-only tokens |
| XSS exposure | A token in `localStorage` is readable by any XSS; in-memory access tokens need a refresh flow |
| Expiry / logout | Requires token store or short lifetime + refresh rotation + reuse detection; logout must revoke |
| Recovery | Independent |
| Admin MFA | Token claims must reflect MFA completion; short-lived privileged tokens |
| Future integrations | Natural for non-browser/API clients |
| Complexity | Higher in the browser: storage, refresh, rotation, revocation and extra code paths |

## Decision

**Option A — Django server-side sessions with CSRF protection is ACCEPTED.** Browser-accessible JWT authentication is not used.

Required controls:

- `HttpOnly` session cookies; `Secure` in production.
- `SameSite=Lax`, or stricter where compatible with the application.
- CSRF protection on every state-changing request; login is CSRF protected; `GET` never changes state.
- Session rotation after login and privilege changes.
- Session invalidation after logout and password changes, and on suspension.
- Idle and absolute session expiry.
- Login throttling (per IP and per account).
- Generic authentication errors that do not expose account existence.
- MFA mandatory for every administrator account.
- Prefer same-site frontend and API deployment.
- Do not expose session identifiers or authentication secrets to frontend JavaScript.
- Database-backed session store by default; Redis optional and never the only copy.

## Rationale

1. **Browser-only audience.** All users are in browsers; server-side sessions avoid storing a usable credential where scripts can read it.
2. **XSS consequence.** With cookies, an XSS bug does not leak a reusable token to an attacker's server; the session is revoked on logout/suspension/expiry.
3. **Built-in revocation.** Server-side sessions revoke immediately (logout, suspension, password change, privilege change), which matters during a live competition.
4. **Less custom security code.** Refresh-token rotation, token theft detection and token revocation are avoided.
5. **Django alignment.** Session and CSRF machinery is the framework's tested default; DRF supports it directly.

## Consequences

- Positive: simpler client, strong revocation, credential not exposed to JavaScript.
- Negative: CSRF handling is mandatory; the same-site origin relationship must be configured in cookie flags, CORS and `CSRF_TRUSTED_ORIGINS`; future non-browser clients need a separate approach.
- Neutral: the frontend API client isolates transport details.

## Security implications

- `SameSite` is a second layer, not a replacement for CSRF tokens.
- Cookie flags must be verified in a production-like environment.
- Login CSRF is in scope: the login endpoint is protected too.
- Session fixation is addressed by rotating the session key at login and on privilege change.
- Session identifiers and auth secrets never appear in logs, responses or frontend-readable storage.

## Alternatives rejected

- **Token in `localStorage`:** rejected because any XSS becomes long-lived credential theft and revocation is harder.
- **JWT in the browser:** rejected by D-02.
- **Refresh cookie + in-memory access token:** not adopted; reconsider only for a future non-browser client with a new decision.

---

## Related documents

- [Decision register](../planning/DECISION_REGISTER.md) — D-02
- [Authentication design](../security/AUTHENTICATION_DESIGN.md)
- [Authentication module](../modules/AUTHENTICATION.md)
- [Security boundaries](../security/SECURITY_BOUNDARIES.md) B1
