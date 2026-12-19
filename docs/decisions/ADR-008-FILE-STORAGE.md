# ADR-008 — File Storage and Secure Delivery

| Field | Value |
|---|---|
| ADR number | 008 |
| Title | File storage and secure delivery for challenge attachments and identity documents |
| Status | **Accepted** — secure file delivery is a confirmed requirement; retention approved as D-12 (attachments) and D-15 (documents); document fields approved as D-05; storage backend chosen at implementation |
| Date | 2026-12-15 |
| Decision owner | Project owner for D-05/D-12/D-15; storage backend is a technical design decision |
| Related | [Integration architecture](../architecture/INTEGRATION_ARCHITECTURE.md) §4, [Challenge access flow](../workflows/CHALLENGE_ACCESS_FLOW.md), [Data protection](../security/DATA_PROTECTION.md) |

---

## Context

Two kinds of private files exist:

1. **Challenge attachments** — files competitors download to solve a challenge (archives, images, binaries, pcaps, source code). They belong to a challenge and are available only to approved competitors while the challenge is open.
2. **Identity documents** — files applicants upload for registration verification (student ID, enrolment proof). They are personal data, read only by staff with `registration.review`.

Confirmed requirement: challenge files must not be publicly accessible merely because a user knows their URL; uploads must be validated, size-limited and stored securely; delivery must be authorised per request. The concrete storage technology is not fixed and hosting is out of scope.

## Options considered

| Option | Storage | Delivery | Verdict |
|---|---|---|---|
| **A. Storage adapter over private local disk (development / small deployment)** | Directory outside the web root; generated keys | Streamed through an authenticated Django endpoint | Viable for development and a single-server event |
| **B. Storage adapter over S3-compatible object storage (production)** | Private bucket / container, no public policy; generated keys | Streamed through the authenticated API, or short-lived signed URL issued after authorisation | Recommended for production |
| C. Public media / web root serving | Static path on the web server | Direct URL | **Rejected** — a known URL is unrestricted access |
| D. Store files in PostgreSQL | `bytea` or large objects | Streamed via API | Rejected for challenge files: bloats the database and backups; documents could be considered but the same adapter is simpler |
| E. Third-party file-sharing links | External service | Public link | **Rejected** — no access control tied to our roles, data leaves our boundary |

## Decision

Adopt a **small storage adapter** in the backend with two private namespaces:

1. **Private storage, outside the web root.** Challenge attachments under a challenge prefix; identity documents under a separate document prefix. Neither is reachable by any static file server path.
2. **Generated storage keys.** The client filename is stored as metadata only; the stored object name is a random or derived key. Path traversal through filenames is impossible.
3. **Upload validation.** Detect content type from the file bytes (not only extension or client header); extension allow-list per file kind; size cap per file kind and per request; compute and store SHA-256; malware scanning where available; treat challenge files as hostile content.
4. **Delivery through an authenticated endpoint.** `GET /api/v1/challenges/{slug}/attachments/{id}` re-checks role, registration approval, event state and challenge availability, then streams the file with `Content-Disposition: attachment` and `Cache-Control: no-store`. Identity documents are streamed only to `registration.review` and every access is audited.
5. **No public CDN or public media path** for either kind. If a signed link is ever used (for example for large challenge files), it is issued only after the same authorisation check, with a short expiry, and the object remains private.
6. **Deletion and retention** go through audited services. Challenge attachment retention follows D-12: eligible competitors only while the event is `ACTIVE` or `FROZEN`; on `ARCHIVED` the original attachments are removed from active storage and backups expire under the documented backup-retention cycle; no publicly accessible copies remain; any public educational release is a separate sanitized export that excludes flags, secrets, credentials, sensitive infrastructure details, live-target details and other confidential information. Document retention follows D-15 in [DATA_PROTECTION.md](../security/DATA_PROTECTION.md) (identity documents 14 days after the event unless a dispute is open; access and deletion audited).
7. **Backup and restore** include the private storage; a database record must never point at a missing object (write the object first, then the record; delete the object only after the record is removed/updated).

The adapter isolates the backend from the provider: local private disk in development, S3-compatible private storage in production. Hosting topology is not decided here.

## Rationale

- **Access control per request** is the only way to enforce competitor-only challenge content and `registration.review`-only documents.
- **Private storage with generated keys** removes the "URL guessing" class of exposure entirely.
- **A storage adapter** keeps the choice of backend replaceable and avoids provider-specific code leaking into domain services.
- **Validation on the server** protects the platform and the storage; the client-side size check is only a convenience.
- **Separate prefixes** reduce the chance that a bug in challenge delivery exposes identity documents.

## Consequences

- Positive: strong access control; no public file URLs; clear separation of public assets from private files; provider-independent.
- Negative: file delivery consumes application bandwidth and worker time (acceptable at event scale); streaming large files needs correct proxy timeouts and range handling if used.
- Neutral: signed links add complexity for limited benefit at this scale; keep direct authenticated streaming as the default.

## Security implications

- Files stored outside the web root are not served by static file servers.
- Content sniffing and execution: experiment with uploaded content is never executed on the server; challenge files are labelled as downloadable artefacts; HTML/SVG served as attachments, not inline.
- Filename sanitisation protects only display metadata; storage paths never derive from client input.
- Document access is audited; download endpoints are rate-limited.
- Upload endpoints require the right permission (`challenge.file` for attachments; registration submission for documents) and size limits at the proxy as well.
- Backups of private storage are access-restricted and encrypted.

## Alternatives rejected

- Public media or static serving (C): fails the confirmed requirement.
- Database blobs for challenge files (D): bloats PostgreSQL and backups, poor streaming.
- External sharing links (E): breaks the security boundary and retention control.

## Approval status

- Secure delivery and private storage are requirements.
- D-12 (attachment retention and post-event access), D-15 (document retention) and D-05 (document requirement and reduced fields) are **accepted**.
- The storage backend (local private disk vs object storage) is chosen at implementation and deployment planning; it does not change the API contract.

---

## Related documents

- [Integration architecture](../architecture/INTEGRATION_ARCHITECTURE.md)
- [Challenge engine](../modules/CHALLENGE_ENGINE.md) §7
- [Data protection](../security/DATA_PROTECTION.md)
- [Security boundaries](../security/SECURITY_BOUNDARIES.md) B4–B5
- [Decision register](../planning/DECISION_REGISTER.md) D-05, D-12
