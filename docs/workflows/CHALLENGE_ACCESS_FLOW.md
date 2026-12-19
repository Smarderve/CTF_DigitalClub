# Challenge Access Flow — KIUT Cyber CTF

How challenge content, attachments and hints are delivered, and how the backend decides what each role may see. Challenge rules live in [CHALLENGE_ENGINE.md](../modules/CHALLENGE_ENGINE.md); this document gives the access sequence and refusal cases.

**Status:** approved design. Decisions applied: D-06 (free hints with configurable access limits), D-09 (static challenges only in the first release), D-12 (attachment retention and removal at `ARCHIVED`).

---

## 1. Two gates and one state

A challenge is open to a competitor only when **all** hold:

1. `publication_status = PUBLISHED` (not `DRAFT`, not `ARCHIVED`).
2. Availability: `available = true` and the optional `available_from`/`available_until` window includes server time.
3. Event state is `ACTIVE` or `FROZEN` (and server time is within the event window).

A guest sees public metadata only when the challenge is published; whether guests see unpublished or unavailable metadata follows the event configuration, and the default is that unavailable challenges are marked unavailable in the guest list rather than hidden.

---

## 2. Access decision flow

```mermaid
flowchart TD
    A[Request for challenge resource] --> B{Authenticated?}
    B -->|No| Z1[401]
    B -->|Yes| C{Resolve event role and permissions}
    C -->|Guest| G{Resource type?}
    C -->|Competitor| P{Registration APPROVED?}
    C -->|Administrator| AD{Has relevant admin permission?}
    G -->|list / detail / stats| GOK[Guest serialiser:<br/>name, category, difficulty,<br/>points where public, solve_count,<br/>first_blood, activity]
    G -->|description / hint / attachment / unlock / submit| GNO[403 FORBIDDEN]
    P -->|No| PNO[403 NOT_ELIGIBLE]
    P -->|Yes| EV{Event ACTIVE or FROZEN?}
    EV -->|No| ENO[409 or 404]
    EV -->|Yes| OP{Challenge open?}
    OP -->|No| ONO[404 NOT_AVAILABLE]
    OP -->|Yes| COK[Competitor serialiser:<br/>description, attachments metadata,<br/>hints state, solved]
    AD -->|No| ANO[403]
    AD -->|Yes| AOK[Admin serialiser or file stream<br/>no flag values]
```

The serialiser is chosen from the role **before** the data is serialised.

---

## 3. Resource-by-resource contract

| Resource | Competitor | Guest | Administrator | Secret boundary |
|---|---|---|---|---|
| Challenge list item | Competitor shape | Public shape (no description/hints/attachments/solved) | Admin list | — |
| Challenge detail | Competitor shape when open; `404` when unavailable | Public shape | Admin shape; flag metadata only with `challenge.flag` | Flag value never present |
| Attachment download | Streamed when open | `403` | Streamed with `challenge.file` | Private storage only |
| Hint list | Unlocked hints + locked hint metadata | `403` | With `hint.manage` | Hint text not in guest payloads or feed |
| Hint unlock | Free; per-challenge access limit; server-side authorisation | `403` | Configure/release with `hint.manage` | — |
| Solve stats | Solve count, first blood per D-13 | Same | Full | No private user data |
| Flag configuration | Never | Never | Write + metadata with `challenge.flag` | Value write-only, scrubbed from audit |
| Live connection info | Not available in the first release (D-09; static only) | Never | Not available in the first release | No platform credentials in target |

---

## 4. Attachment access sequence

```mermaid
sequenceDiagram
    participant C as Competitor browser
    participant API as API
    participant CH as challenges
    participant EV as events
    participant REG as registrations
    participant FS as Private file storage
    C->>API: GET /api/v1/challenges/web-01/attachments/12 (session cookie)
    API->>REG: role_for_event(user, event)
    REG-->>API: COMPETITOR (approved)
    API->>EV: accepts_submissions(event) / active context
    EV-->>API: true
    API->>CH: open_attachment(actor, challenge_slug, attachment_id)
    CH->>CH: challenge published, available, in window
    CH->>CH: attachment belongs to challenge
    CH->>FS: open private object by generated storage key
    FS-->>CH: bytes stream
    CH-->>C: 200 application/octet-stream<br/>Content-Disposition: attachment; filename="source.zip"<br/>Cache-Control: no-store
```

Refusal cases:

| Case | Result |
|---|---|
| Guest calls the endpoint with a valid session | `403`, no bytes |
| Competitor of another event or unapproved competitor | `403 NOT_ELIGIBLE` |
| Challenge not available / archived | `404 NOT_AVAILABLE` |
| Attachment id belongs to another challenge | `404` |
| Guessed storage path requested from the public server | Not served; private storage has no public path |
| Event not `ACTIVE`/`FROZEN` | `409` or `404` |

The client never receives a direct file URL. The React client downloads through the authenticated fetch and saves the blob ([FRONTEND_DESIGN.md](../architecture/FRONTEND_DESIGN.md) §6.2).

---

## 5. Hint access flow (D-06 accepted)

```mermaid
sequenceDiagram
    participant C as Competitor
    participant API as API
    participant CH as challenges
    participant DB as PostgreSQL
    C->>API: POST /api/v1/challenges/web-01/hints/3/access
    API->>CH: access_hint(actor, hint_id)
    CH->>CH: competitor eligible, challenge open, hint belongs to challenge, released, access limit not reached
    CH->>DB: INSERT HintUnlock (unique hint_id, user_id)
    CH-->>C: 201 { text }
```

- Hints are **free** in the first release: no points are deducted and no ledger entry is written.
- Guests and unauthenticated visitors are refused (`403`); hint text never appears in guest responses or the public activity feed.
- Per-challenge access limits are configurable; an access beyond the limit is refused server-side.
- The access record is idempotent per `(hint, user)`: a repeat returns `409 ALREADY_ACCESSED` or the already-accessed hint (documented in the API).
- The data model keeps a future cost path, but it is **disabled** in the first release.

---

## 6. Live challenge access — deferred (D-09 accepted: static only in the first release)

The platform does **not** provision or host live targets in the first release. Future live infrastructure must satisfy the ADR-009 boundary: separate hosts or isolated infrastructure, no access to the main application database or internal services, no shared credentials, network restrictions, resource and lifetime limits, isolation between targets, validated target URLs/link-out, and a separate threat model and security review. The application-side contract for a future approved design:

1. The challenge record has `delivery_type = LIVE` and validated `live_config` (connection template or reference).
2. When a competitor opens the challenge and it is open, the platform returns connection information only to that competitor (and only if the platform is configured to expose it directly).
3. If a provisioner is integrated, the request goes through an internal service interface (create / status / extend / destroy) authenticated with a dedicated credential. The platform records instance state, owner and lifecycle events.
4. The target runs in a separate network segment with no route to the API, database, session store, private files or other competitors' instances. No platform credentials exist inside the target.
5. The flag for a live challenge is generated and stored platform-side where the design requires per-instance flags; a destroyed instance's flag is invalidated.
6. A competitor's browser connects directly to the target address; the platform does not proxy target traffic through its API origin.

The full boundary is in [SECURITY_BOUNDARIES.md](../security/SECURITY_BOUNDARIES.md) B8–B9 and [ADR-009](../decisions/ADR-009-CHALLENGE-ISOLATION.md).

---

## 7. Publication changes and mid-event edits

| Action | Effect |
|---|---|
| Publish | Challenge becomes visible per availability; publish guard requires a flag |
| Set unavailable / retire | Competitor access stops immediately; existing solves stand; guest view marks unavailable |
| Edit description / points mid-event | Allowed with audit; change log records previous values for fairness-relevant fields |
| Rotate flag | Audited without the value; existing solves stand unless separately corrected; announce if needed |
| Replace attachment | New row (audited); competitors may hold the old file |
| Archive | Event `ARCHIVED`: original attachments are removed from active storage and not served; the challenge record is kept for the results record; sanitized exports only (D-12) |

---

## 8. Verification checklist

| Test | Group |
|---|---|
| Guest list/detail has no forbidden keys (`description`, `hints`, `attachments`, `flag`, `expected_answer`) | GI |
| Guest attachment/hint/unlock requests refused with no content | GI |
| Competitor of another event refused | AZ |
| Unapproved or rejected competitor refused | AZ |
| Unavailable challenge returns 404 to competitor | GI / FV |
| Attachment download checks role, approval, state, availability | FA |
| Direct private storage path not publicly reachable | FA |
| Flag fields absent from every role response | FV |
| Hint access idempotent; free (no ledger entry); guest refused; access limit enforced | CH tests |
| Archived event serves no original attachments | FA |

---

## Related documents

- [Challenge engine](../modules/CHALLENGE_ENGINE.md)
- [Access control](../security/ACCESS_CONTROL.md)
- [Submission and scoring flow](SUBMISSION_AND_SCORING_FLOW.md)
- [API specification: challenges](../api/API_SPECIFICATION.md)
- [ADR-009 Challenge isolation](../decisions/ADR-009-CHALLENGE-ISOLATION.md)
