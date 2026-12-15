# Challenge Engine — KIUT Cyber CTF

Owns: categories, challenge definitions, content access, attachments, hints, flag configuration, and the two challenge delivery models.

---

## 1. Separation of concerns

| Concept | Where it lives | Notes |
|---|---|---|
| Challenge definition | `challenges` application | Content and configuration |
| Access decision | Backend service, using role + event state + availability | Never the frontend |
| Points | `scoring` application | The challenge stores configuration; awarding belongs to scoring |
| Solve record | `submissions` / `scoring` | The challenge only displays a derived count |

## 2. Categories

Administrators with `challenge.manage` create, rename, reorder and remove categories.

Example categories (a starting point, not a fixed list): Web Exploitation, Cryptography, Digital Forensics, Reverse Engineering, Binary Exploitation, OSINT, Miscellaneous.

Rules:

| Operation | Rule |
|---|---|
| Create | Name and slug unique per event |
| Rename | Allowed; the slug stays stable if challenges link to it, or is regenerated with redirects |
| Reorder | Display order is data |
| Delete | Refused while the category contains challenges. The administrator must move or delete them first. The refusal message must say how many challenges block it. |
| Deactivate | Allowed; the category is hidden from competitors but retained for history |

## 3. Challenge fields

| Field | Required | Notes |
|---|---|---|
| Name | Yes | Shown to competitors and guests |
| Slug | Yes | Stable, unique per event, used in URLs |
| Description | Yes | Markdown or plain text per the configured format. Competitors only. |
| Category | Yes | Must belong to the same event |
| Difficulty | Yes | Easy / Medium / Hard / Insane, or an event-defined scale |
| Delivery type | Yes | `STATIC` or `LIVE` |
| Scoring mode | Yes | `FIXED` or `DYNAMIC` |
| Base points | Yes | Positive integer |
| Minimum points | Dynamic only | Must be `<=` base points |
| Attachments | No | Static challenges usually have at least one |
| Hints | No | Zero or more |
| Flag configuration | Yes before availability | See §6 |
| Availability | Yes | Flag plus optional `available_from` / `available_until` |
| Publication status | Yes | `DRAFT`, `PUBLISHED`, `ARCHIVED` |
| Author | Yes | Recorded for audit |
| Solve count | Derived | Cached for listing |

## 4. Publication versus availability

Two independent gates. A challenge is visible to a competitor only when **both** pass.

```mermaid
flowchart LR
    A[DRAFT] -->|publish| B[PUBLISHED]
    B -->|available flag + window reached| C[Available to competitors]
    C -->|window ends or retired| D[Published, unavailable]
    D -->|re-enable| C
    B -->|archive| E[ARCHIVED]
    D -->|archive| E
```

| State | Competitor list | Competitor detail | Guest metadata |
|---|---|---|---|
| Draft | No | No | No |
| Published, not available | No | No | No |
| Published, available | Yes | Yes | Yes (metadata only) |
| Published, unavailable | Yes, marked unavailable | Openable, no submission | Yes, marked unavailable |
| Archived | No | No | Optional in results |

The backend decides. A direct request for an unavailable challenge returns `404` to a competitor rather than leaking that it exists.

## 5. Access control per role

| Resource | Competitor | Guest |
|---|---|---|
| Name, category, difficulty | Yes | Yes |
| Point value | Yes | Yes, where the event marks points public |
| Solve count, first-blood holder | Yes | Yes |
| Description | Yes, when available | **No** — field absent from the response |
| Attachments | Yes, authenticated download | **No** — endpoint refuses |
| Hints | Yes, per unlock rules | **No** — endpoint refuses |
| Flag submission | Yes | **No** — endpoint refuses |

Implementation rule: choose the serialiser by role **before** serialising. Never serialise a full object and then strip fields, because a later field addition would leak by default.

## 6. Flag configuration

Each challenge has one or more flag records with a matching rule.

| Setting | Options | Default |
|---|---|---|
| Case sensitivity | Sensitive / insensitive | Sensitive |
| Whitespace | Exact / trimmed | Trimmed |
| Prefix rule | Required prefix (for example `KIUT{`), optional | Configured per event |
| Multiple accepted values | One primary plus optional alternates | One |
| Storage form | To be confirmed at implementation | Not decided |

Rules:

1. The flag value is never returned by any read endpoint, to any role.
2. It is never written to logs, audit entries, error responses or exceptions.
3. Comparison happens in one utility function, used by the submission pipeline only.
4. Rotating a flag is an audited action. Existing solves remain valid unless a separate correction is posted.
5. A challenge cannot become available without a valid flag configuration. This is a transition guard.

## 7. Attachments

| Aspect | Requirement |
|---|---|
| Storage | Private storage, outside any public media path |
| Naming | Generated storage key; the client filename is metadata only |
| Validation | Content type checked from the file content, extension checked, size limit enforced per type |
| Delivery | Authenticated endpoint that checks role, registration status, event state and challenge availability |
| Caching | `no-store` or a short private cache; never a public CDN path |
| Integrity | Store a checksum; verify it when serving large files |
| Deletion | Audited; refused if the challenge is available and the file is its only deliverable |
| Retention | Retention and post-event access policy is open (D-12) |

## 8. Hints

| Rule | Requirement |
|---|---|
| Visibility | A hint is hidden until unlocked |
| Unlock modes | Free, manual unlock by request, or point cost. The schema must support all three. The policy is open (D-06) |
| Unlock record | Per competitor and hint, with timestamp |
| Cost application | If a cost mode is approved, the deduction is a `ScoreLedgerEntry` with cause `HINT`, never a silent edit |
| Content | Competitor only |
| Ordering | Hints are ordered; a later hint may be revealed only after an earlier one, if the event configures it |
| Exposure | Hint text never appears in guest responses or in the leaderboard feed |

## 9. Delivery models

The platform supports mixed challenge types. They are documented as separate models because they have different risks and different infrastructure.

### 9.1 Static challenges

The challenge is a downloadable artefact: a file, a pcap, a binary, an image, an archive, or text in the description.

| Requirement | Detail |
|---|---|
| Content | Description plus one or more attachments |
| Infrastructure | None beyond the platform |
| Risk | Malware in attachments (protect the competitor's machine and the platform's storage), large file abuse |
| Controls | Upload validation, size limits, checksum, private delivery, a warning label on executable content |
| Verification | The flag must be derivable from the artefact plus the description |

### 9.2 Live challenges

The challenge is an interactive target: a running service, a web application, a machine.

| Requirement | Detail |
|---|---|
| Content | Connection details, credentials or a launch action, plus the description |
| Infrastructure | External environment, provisioned and isolated |
| Risk | A vulnerable target is intentionally exploitable. It must not reach the platform's database, session store, private files or the network of other participants. |
| Controls | Network isolation per instance, no route to internal services, per-competitor instance where required, resource caps, a provisioning audit record |
| Verification | The flag is reachable only through the intended vulnerability |

**Live challenge provisioning and isolation is an integration point, not an implemented feature (D-09).** The documentation must stay honest about this. The challenge model must be able to store the delivery type and connection information without committing to a provisioning technology.

Requirements that apply once implemented:

1. A live target must never share a network with the API or database.
2. Instance lifecycle (start, expire, reset) must be recorded.
3. An expired instance must not leave a flag valid for a new instance unless intended.
4. A competitor must not be able to reach another competitor's instance unless the challenge is shared by design.

## 10. Challenge lifecycle for administrators

```mermaid
flowchart TD
    A[Create draft] --> B[Set metadata, category, difficulty, points]
    B --> C[Write description]
    C --> D[Upload attachments or configure live target]
    D --> E[Configure flag and matching rule]
    E --> F[Add hints if used]
    F --> G[Preview as competitor]
    G --> H{Flags valid and content complete?}
    H -->|No| B
    H -->|Yes| I[Publish]
    I --> J[Set availability]
    J --> K[Visible to competitors when available]
```

Each step writes an audit entry. Editing a challenge after it is available is allowed but audited, and the audit records which fields changed. Changing a flag after solves exist is highlighted to the administrator as a significant action.

## 11. Modification history

Challenge creation and modification history records: who created it, who changed which fields, when, and the previous values for fields that affect competition fairness (points, flag configuration, availability, description). Description edits are recorded because a changed description can change solvability.

## 12. Edge cases

| Case | Behaviour |
|---|---|
| Category deleted while referenced | Refused with a count of referencing challenges |
| Challenge published with no flag | Refused by the publish guard |
| Attachment replaced after competitors downloaded it | Allowed only with an audit entry and a note that competitors may hold the previous version |
| Challenge unpublished mid-event | Competitors lose access immediately; existing solves stand |
| Challenge archived after the event | Retained for the results record; content no longer served by default |
| Challenge with a live target whose instance is down | The challenge shows a service-unavailable notice; submissions still work if the flag is reachable by other means, otherwise the administrator disables availability |
| Duplicate slugs across events | Allowed, unique per event only |

## Open decisions

| ID | Topic |
|---|---|
| D-06 | Hint pricing and limits |
| D-09 | Live challenge deployment and isolation |
| D-12 | Attachment retention and access policy |

## Related documents

- [Submission and flag validation](SUBMISSION_AND_FLAG_VALIDATION.md)
- [Scoring and first blood](SCORING_AND_FIRST_BLOOD.md)
- [Database design](../architecture/DATABASE_DESIGN.md)
- [Access control](../security/ACCESS_CONTROL.md)
