# Authentication Security Implementation Notes

This note records the implemented authentication, recovery, MFA, verification and
account-security behaviour added to the existing Django session + React SPA
architecture.

## Password policy and storage

- Minimum 15 characters for single-factor passwords, maximum 1024 characters.
  Passwords are never trimmed or case-normalised.
- `KiutPasswordValidator` rejects common/breached entries, repeated-only
  passwords, simple sequences and account-derived passwords (username, email
  local part, full name).
- Argon2id is the primary hasher (`m=102400, t=2, p=8` with the installed
  `argon2-cffi` defaults). Local benchmark on 2026-12-31: about 88 ms per hash.
- Password visibility toggles exist on login, registration, forced password
  change, reset and settings forms; password inputs allow manager autofill and
  pasting (`current-password` / `new-password`).

## Registration and duplicate prevention

- Emails are trimmed and lower-cased before validation and storage.
- Database constraints enforce case-insensitive email uniqueness
  (`uniq_email_case_insensitive` on `Lower(email)`) and case-insensitive
  username uniqueness (`uniq_username_case_insensitive`).
- Usernames are trimmed, lower-cased, restricted to `[a-z0-9_]{3,30}`, and
  checked against a reserved-name policy with suggestions.
- Phone numbers are validated and stored in E.164 form; they are not treated as
  verified.
- Serializers reject unknown fields, role/status fields and non-transactional
  partial records. Registration runs inside a transaction.

## Sessions, logout and cookies

- Server-side Django database sessions (`kiut_sessionid`), HttpOnly, SameSite=Lax,
  host-only cookie, Secure in production, path `/`.
- Session key rotates on login; login challenge and authenticated sessions are
  separate.
- Idle and absolute expiry are enforced in middleware; administrators have
  stricter limits (4 h absolute, 30 min idle by default).
- Logout deletes the server session and clears the cookie; the SPA clears auth
  state, MFA challenge, notifications, password/MFA fields, loading state,
  password visibility and per-user UI state. Login after logout starts empty.
- A global `kiut:session-expired` event clears auth state, stores a one-time
  notice and sends the user to login. `pageshow` with `persisted` re-checks the
  server session to cover back-forward cache restores.
- Password change, password reset, deactivation and administrator
  suspension/restriction revoke the affected server sessions.

## Password recovery and email verification

- `POST /api/v1/auth/password/forgot/` always returns a generic response and
  creates a hashed, single-use, expiring `PasswordResetToken` when the account
  exists. Previous unused tokens are invalidated.
- `POST /api/v1/auth/password/reset/` validates the token hash, expiry and
  account, applies the full password policy, revokes sessions, notifies the
  owner and returns a generic failure for invalid/reused tokens.
- Email verification uses hashed, single-use, expiring
  `EmailVerificationToken` records with `VERIFY` and `CHANGE` purposes.
  Registration sends an initial verification email. Resends are rate-limited
  and cooled down. Verification is separate from account status, competition
  registration/eligibility and administrator permissions.
- Email change requires the current password, keeps the old address active
  until the new address is verified, notifies the old address and rejects
  duplicates.
- `REQUIRE_EMAIL_VERIFICATION` controls whether unverified accounts are blocked
  at login (default `False` to avoid locking existing accounts).

## MFA and administrator security

- Administrator MFA remains mandatory; no authenticated admin session exists
  before MFA verification. Secrets remain encrypted, recovery codes are hashed
  single-use values, and enrolment/reset events notify the user and are audited.
- `POST /api/v1/auth/mfa/recovery-codes/` lets an authenticated,
  MFA-verified administrator regenerate recovery codes after re-entering the
  current password; old codes stop working immediately.
- Administrator suspension/deactivation and password resets revoke sessions,
  record audit events and send security notice emails (temporary passwords are
  never emailed).
- The `create_superadmin` command validates the initial password against the
  full policy. `reset_admin_access` remains the secure CLI recovery path.

## Frontend privacy and caching

- No passwords, MFA secrets, recovery codes or session identifiers are stored
  in `localStorage`, `sessionStorage`, IndexedDB or URLs. Only non-sensitive UI
  preferences (theme, sidebar, tour completion, entry-reveal marker) are kept.
- API responses include `Cache-Control: no-store` and restrictive API CSP and
  framing headers through `SecurityHeadersMiddleware`. Production enforces HTTPS,
  HSTS, secure cookies and explicit host/CORS/CSRF allow-lists.
- New pages: `/forgot-password`, `/reset-password`, `/verify-email`; settings
  adds email verification resend, pending email-change display, administrator
  recovery-code regeneration and account deactivation with password + explicit
  confirmation.

## Remaining production actions

- Configure a real email provider (`EMAIL_HOST`, `EMAIL_PORT`,
  `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `DEFAULT_FROM_EMAIL`) and
  `FRONTEND_BASE_URL`; production automatically uses SMTP when `EMAIL_HOST` is
  set and no explicit backend is configured.
- Verify HTTPS cookie/HSTS/CORS/CSRF headers on the deployed origin and check
  the frontend CDN caching rules for `/index.html`.
- Run the new migration (`accounts.0011`) against a production PostgreSQL copy
  before deploy; a copy of the local SQLite database migrated cleanly.
- Browser/device matrix testing (Chrome, Firefox, Edge, Safari, Android, iOS)
  was not performed locally.
