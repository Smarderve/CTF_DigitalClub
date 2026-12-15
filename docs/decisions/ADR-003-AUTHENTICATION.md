# ADR-003 — Authentication Method

| Field | Value |
|---|---|
| ADR number | 003 |
| Title | Authentication method: session cookie versus token |
| Status | **Pending approval** — recommendation only; decision ID **D-02** |
| Date | 2026-12-15 |
| Decision owner | Project owner |
| Related | [Authentication design](../security/AUTHENTICATION_DESIGN.md), [Authentication module](../modules/AUTHENTICATION.md), [Decision register](../planning/DECISION_REGISTER.md) D-02 |

---

## Context

The application is a standalone React + TypeScript single-page application served to browsers, talking to a Django + DRF backend over `/api/v1/`. Users are competitors, guests and administrators. Administrators hold elevated permissions. Authentication must support login, logout, session expiry, password change, account recovery, administrator MFA and immediate access revocation. There is no SSO and no dependency on KIUT Digital Club accounts.

The project's initial preference is secure session-cookie authentication, but this is not confirmed.

## Options considered

### A. Secure session cookie

| Aspect | Detail |
|---|---|
| How | Django server-side session; browser stores an opaque session id in an `HttpOnly`, `Secure`, `SameSite` cookie |
| CSRF | Token required on state-changing requests; login also CSRF protected |
| XSS exposure | JavaScript cannot read the session cookie; an XSS bug can still act with the session while the tab is open |
| Expiry / logout | Server-side session deletion; absolute and idle expiry; rotation on login |
| Recovery | Independent of the transport (single-use token) |
| Admin MFA | Partial login until second factor verified |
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
| Complexity | Higher in the browser: storage, refresh, rotation, revocation and extra code paths to get right |

## Decision (recommended, pending approval)

**Recommend Option A: secure session-cookie authentication** for the browser application, with Django's CSRF protection enabled and not bypassed for API convenience.

Required controls if approved:

- `HttpOnly`, `Secure` (outside local development), `SameSite=Lax` at minimum; the exact `SameSite` and CORS configuration depends on whether the SPA and API are same-site (confirm with D-02).
- CSRF token on `POST`/`PATCH`/`PUT`/`DELETE`; login CSRF protected; `GET` never changes state.
- Session key rotation on login; server-side deletion on logout; invalidation on password change, password reset and suspension.
- Database-backed session store by default; Redis optional and never the only copy.
- Exact-origin CORS with credentials; never wildcard with credentials.
- Administrator second factor required before a privileged session is issued.

This is a **recommendation**, not an approved decision.

## Rationale

1. **Browser-only audience.** All users are in browsers. The session cookie matches the use case and avoids storing a usable credential where scripts can read it.
2. **XSS consequence.** With cookies, an XSS bug does not leak a reusable token to an attacker's server; the session is still usable only in the victim's browser context and is revoked on logout/suspension/expiry.
3. **Built-in revocation.** Server-side sessions revoke immediately (logout, suspension, password change), which matters during a live competition.
4. **Less custom security code.** Refresh-token rotation, token theft detection and token revocation are avoided.
5. **Django alignment.** Session and CSRF machinery is the framework's tested default; DRF supports it directly.

## Consequences

- Positive: simpler client, strong revocation, credential not exposed to JavaScript.
- Negative: CSRF handling is mandatory (a real control, not optional); the frontend and API origin relationship must be decided and reflected in cookie flags, CORS and `CSRF_TRUSTED_ORIGINS`; future non-browser clients need a separate approach.
- Neutral: the frontend API client isolates transport details, so the client code is small either way.

## Security implications

- `SameSite` is a second layer, not a replacement for CSRF tokens.
- Cookie flags must be verified in a production-like environment, not only in local development where `Secure` may be off.
- Login CSRF is in scope: the login endpoint is protected too.
- Session fixation is addressed by rotating the session key at login.
- If cross-site deployment is chosen, `SameSite=None; Secure` increases CSRF exposure and requires the token control to be verified carefully.

## Alternatives rejected

- **Option B (token in localStorage):** rejected for the browser because any XSS becomes long-lived credential theft and revocation is harder.
- **Option B with refresh cookie + in-memory access token:** technically sound but adds custom token-handling code with no current need; reconsider if a non-browser client (for example a live-challenge provisioner) requires token auth.

## Approval required

The project owner must confirm D-02:

1. Choose Option A or B.
2. If A: confirm whether the SPA and API are served on the same site (which sets `SameSite`, CORS and CSRF origin configuration).
3. If B: decide token type, storage, lifetime, refresh and revocation before coding.

---

## Related documents

- [Decision register](../planning/DECISION_REGISTER.md) — D-02
- [Authentication design](../security/AUTHENTICATION_DESIGN.md)
- [Authentication module](../modules/AUTHENTICATION.md)
- [Security boundaries](../security/SECURITY_BOUNDARIES.md) B1
