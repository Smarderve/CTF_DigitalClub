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

## 2. Official categories

The challenge system uses eight official categories. Their canonical definitions live in `apps/challenges/categories.py` (`OFFICIAL_CATEGORY_DEFINITIONS`). The exact display names and slugs are:

| Order | Display name | Slug | Purpose |
|---|---|---|---|
| 0 | Crypto | `crypto` | Cryptography, encodings, ciphers, hashes and cryptographic analysis. |
| 1 | Web | `web` | Web application security, HTTP, authentication, input validation and API security. |
| 2 | Pwn | `pwn` | Binary exploitation, memory corruption, buffer overflows and program behaviour. |
| 3 | Forensic | `forensic` | File and metadata analysis, disk and memory evidence, network traffic and packet analysis. |
| 4 | OSINT | `osint` | Public information discovery, image and metadata investigation, website and social analysis. |
| 5 | Reversing | `reversing` | Executable and binary analysis, decompilation, disassembly and program behaviour. |
| 6 | Quantum | `quantum` | Quantum computing, algorithms, circuits, cryptography and information concepts. |
| 7 | Blockchain | `blockchain` | Smart contracts, blockchain transactions, Web3 security, Solidity and protocol concepts. |

### 2.1 Database representation

- Each event owns `ChallengeCategory` rows (`event`, `name`, `slug`, `description`, `order`, `is_active`, timestamps).
- Unique constraints prevent duplicate `(event, slug)` and `(event, name)` rows.
- `Challenge.category` is a `PROTECT` foreign key to `ChallengeCategory`. Deleting a referenced category is refused; setting `is_active=False` keeps existing challenge history intact without offering the category to new challenges.
- The eight categories are created on demand per event by `ensure_official_categories(event)` in the seed command and challenge creation service.
- Migration `0007_challengecategory_and_category_fk` maps unambiguous legacy names/slugs to official categories, preserves uncertain legacy categories as inactive rows (for manual reassignment), and supports a reverse data path back to string names.

### 2.2 Backend validation and API representation

- Challenge create/update accepts an official category slug or exact display name; anything else returns `400 VALIDATION_ERROR` with a `category` field error.
- Category lists (`/api/v1/competition/challenge-categories/` and `/api/v1/admin/challenge-categories/`) always return all eight official definitions with `slug`, `name`, `description`, `order` and competitor challenge counts.
- Challenge payloads return `category` as the display name and `category_slug` as the stable identifier. Public guest metadata keeps only `id`, `title`, `category`, `category_slug` and `difficulty`.
- Challenge lists support server-side `category` (slug), `difficulty`, `status`/`solved`, `search`/`q`, `points`, `sort`, `page` and `page_size`. Responses include `total`, `count`, `page`, `page_size`, `pages` and `summary` (`total`, `solved`, `unsolved`) in addition to `challenges`.
- Admin challenge lists support server-side `category` (slug), `state`, `search`/`q` and `event` filters.

### 2.3 Frontend and dashboard behaviour

- Competitor discovery (`ChallengesPage`) renders category cards from the backend list, filters through API query parameters, resets pagination on filter changes, shows category labels on challenge cards and preserves loading, empty and error states.
- Admin challenge management renders only the eight official categories in its create/edit selectors, sends slugs to the backend, groups challenges by category, filters/search on the server side, shows a legacy-category warning when an old category is still attached, and offers an inline participant preview.
- Competitor dashboard category completion always includes all eight official categories (including zero-count categories). Admin dashboard shows challenge counts and published counts per official category with links to `/admin/challenges?category=<slug>`.

### 2.4 Category operations

| Operation | Rule |
|---|---|
| List | All eight official categories are always available for an event |
| Create challenge / update category | Server resolves only official slugs or exact names |
| Rename / reorder | Managed through the canonical definitions and a data migration; existing category slugs stay stable |
| Delete | Refused while referenced (`PROTECT`); use `is_active=False` to retire a category without breaking existing challenges |
| Legacy review | Uncertain legacy categories are kept inactive and reported for manual reassignment |

### 2.5 Developer workflow for future category changes

1. Update `OFFICIAL_CATEGORY_DEFINITIONS` (slug, exact name, description, order) in `backend/apps/challenges/categories.py`.
2. Add a Django data migration that creates/updates the `ChallengeCategory` rows for each event and safely maps any affected challenges; preserve unknown old values on inactive legacy rows.
3. Update `frontend/src/challengeCategories.ts` fallback list and `CategoryGlyph` keys in `frontend/src/components/DashboardArt.tsx`.
4. Update seed classification in `backend/apps/challenges/management/commands/_seed_content.py` / `_seed_content_new.py` and documentation.
5. Add or update backend tests in `backend/apps/challenges/tests_categories.py` and frontend tests before release.

## 3. Challenge fields

| Field | Required | Notes |
|---|---|---|
| Name | Yes | Shown to competitors and guests |
| Slug | Yes | Stable, unique per event, used in URLs |
| Description | Yes | Markdown or plain text per the configured format. Competitors only. |
| Category | Yes | Must belong to the same event |
| Difficulty | Yes | Easy / Medium / Hard / Insane, or an event-defined scale |
| Delivery type | Yes | `STATIC` in the first release; `LIVE` is reserved and disabled (D-09) |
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
| Retention | Original attachments are accessible only to eligible competitors while the event is `ACTIVE` or `FROZEN`; guests and unauthenticated visitors never receive them. On `ARCHIVED`, original attachments are removed from active storage; backups expire under the documented backup-retention cycle; no publicly accessible copies remain. Public educational material only as separate sanitized exports excluding flags, secrets, credentials, sensitive infrastructure details, live-target details and other confidential competition information (D-12 accepted) |

## 8. Hints (D-06 accepted)

| Rule | Requirement |
|---|---|
| Cost | Free in the first release: accessing a hint does not deduct points and writes no ledger entry |
| Who may access | Eligible competitors only; guests and unauthenticated visitors cannot access hints |
| Configuration | Administrators with `hint.manage` create, configure and release hints; per-challenge hint access limits may be configured |
| Authorisation | Every hint access is authorised server-side (role, registration, event state, challenge availability, access limit) |
| Unlock record | Per competitor and hint, with timestamp (`hint_unlocks`, unique `(hint_id, user_id)`) |
| Visibility | A hint is hidden until released/accessed according to the event configuration |
| Extensibility | The data model stays extensible for future paid or point-deducted hints, but that functionality is not enabled in the first release |
| Content | Competitor only |
| Ordering | Hints are ordered; a later hint may be revealed only after an earlier one, if the event configures it |
| Exposure | Hint text never appears in guest responses, unauthenticated responses or the leaderboard feed |

## 9. Delivery models

The platform supports mixed challenge types. They are documented as separate models because they have different risks and different infrastructure.

### 9.1 Static challenges (the only model in the first release, D-09)

The challenge is a downloadable artefact: a file, a pcap, a binary, an image, an archive, or text in the description.

| Requirement | Detail |
|---|---|
| Content | Description plus one or more attachments |
| Infrastructure | None beyond the platform |
| Risk | Malware in attachments (protect the competitor's machine and the platform's storage), large file abuse |
| Controls | Upload validation, size limits, checksum, private delivery, a warning label on executable content |
| Verification | The flag must be derivable from the artefact plus the description |

### 9.2 Live challenges — not in the first release (D-09 accepted)

The challenge is an interactive target: a running service, a web application, a machine. **The first release supports static challenge resources and downloadable attachments only.** Do not deploy vulnerable challenge applications, live targets or challenge infrastructure in the first release. The architecture stays extensible for future interactive challenges.

| Requirement | Detail |
|---|---|
| Content | Connection details, credentials or a launch action, plus the description |
| Infrastructure | External environment, provisioned and isolated |
| Risk | A vulnerable target is intentionally exploitable. It must not reach the platform's database, session store, private files or the network of other participants. |
| Controls | Network isolation per instance, no route to internal services, per-competitor instance where required, resource caps, a provisioning audit record |
| Verification | The flag is reachable only through the intended vulnerability |

Future live challenge infrastructure must have (D-09, ADR-009):

1. Separate hosts or appropriately isolated infrastructure.
2. No access to the main application database or internal services.
3. No shared credentials with the main application.
4. Network restrictions in both directions.
5. Resource and lifetime limits.
6. Isolation between targets.
7. Validated target URLs and link-out information.
8. A separate threat model and security review before deployment.

The `LIVE` delivery type is not enabled in the first release.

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
| Live delivery type requested in the first release | Rejected/disabled: only static challenges are supported (D-09) |
| Duplicate slugs across events | Allowed, unique per event only |

## Accepted decisions

| ID | Topic | Status |
|---|---|---|
| D-06 | Free hints with configurable per-challenge access limits; guests refused; no point deduction | Accepted |
| D-09 | Static challenges only for the first event; live targets deferred with isolation boundary | Accepted |
| D-12 | Attachments for eligible competitors only in `ACTIVE`/`FROZEN`; removed at `ARCHIVED`; sanitized exports only | Accepted |

No open decision applies to this module.

## Related documents

- [Submission and flag validation](SUBMISSION_AND_FLAG_VALIDATION.md)
- [Scoring and first blood](SCORING_AND_FIRST_BLOOD.md)
- [Database design](../architecture/DATABASE_DESIGN.md)
- [Access control](../security/ACCESS_CONTROL.md)
