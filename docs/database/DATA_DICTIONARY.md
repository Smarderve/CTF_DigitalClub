# Data Dictionary — KIUT Cyber CTF

Logical field definitions for every entity. A **logical design**: no Django models exist, and exact Django field classes are chosen at implementation time. The fields below reflect decisions D-01 to D-15 (accepted 2026-12-15).

**How to read this document**

- **Type** is the PostgreSQL type: `bigint`, `text`, `boolean`, `integer`, `timestamptz`, `jsonb`, `inet` (avoid; prefer hashed text).
- **Null**: `Y` = nullable, `N` = `NOT NULL`. A nullable column has a stated meaning.
- **Key / constraint**: `PK`, `FK`, `UK` (unique), `IX` (indexed).
- **Sensitivity**: `Public` (safe for public display), `Internal` (staff/operational), `Personal` (personal data, limited access), `Confidential` (sensitive personal or competition data), `Secret` (must never leave the server).
- **Editable**: `User` (self-service), `Admin` (through an admin workflow), `System` (only the backend writes it), `Immutable` (never changes after creation).

Canonical state values are in [docs/README.md](../README.md) consistency checklist. Constraints are listed in detail in [DATA_INTEGRITY_RULES.md](DATA_INTEGRITY_RULES.md).

---

## 1. Identity and access

### 1.1 `users` (accounts)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `email` | text | N | UK (case-insensitive, normalised) | Email format; length ≤ 254; stored trimmed and lower-cased | Personal | User (with re-verification) / Admin |
| `password_hash` | text | N | — | Argon2id PHC string; never a custom format | Secret | User (via password change) / System |
| `account_state` | text | N | CHECK in (`PENDING_VERIFICATION`, `ACTIVE`, `SUSPENDED`, `DEACTIVATED`) | Default `PENDING_VERIFICATION` | Internal | System (admin actions go through services) |
| `email_verified_at` | timestamptz | Y | — | NULL until verified | Internal | System |
| `last_login_at` | timestamptz | Y | — | Server time | Internal | System |
| `failed_login_count` | integer | N | CHECK ≥ 0 | Default 0; reset on success | Internal | System |
| `locked_until` | timestamptz | Y | — | Temporary, self-expiring | Internal | System |
| `created_at` / `updated_at` | timestamptz | N | — | Server time | Internal | System |

### 1.2 `user_profiles` (accounts)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `user_id` | bigint | N | PK, FK users | 1:1 | Internal | System |
| `full_name` | text | N | — | Length 1–150; trimmed | Personal | User (audited when registration exists) |
| `display_name` | text | Y | — | Length 1–60; default = full name; public unless the competitor opted out (D-13) | Personal | User |
| `leaderboard_opt_out` | boolean | N | — | Default false; true excludes the competitor from the public leaderboard and public solve feed only; score and internal standing unchanged (D-13) | Internal | User |
| `preferred_language` | text | Y | — | Short code | Internal | User |
| `updated_at` | timestamptz | N | — | — | Internal | System |

### 1.3 `administrator_permissions` (accounts)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `user_id` | bigint | N | FK users | — | Internal | System |
| `permission_code` | text | N | CHECK in the 20 codes; unique active `(user_id, permission_code, event_id)` | Code constant list | Confidential | Admin (`admin.manage`) |
| `event_id` | bigint | Y | FK events | NULL = global grant | Confidential | Admin |
| `granted_by_id` | bigint | N | FK users | — | Internal | System |
| `granted_at` | timestamptz | N | — | — | Internal | System |
| `revoked_at` | timestamptz | Y | — | NULL while active | Internal | System |
| `revoked_by_id` | bigint | Y | FK users | — | Internal | System |
| `reason` | text | Y | — | Recommended on grant and revoke | Internal | Admin |

### 1.4 `account_tokens` (accounts)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `user_id` | bigint | N | FK users | — | Internal | System |
| `token_kind` | text | N | CHECK in (`EMAIL_VERIFY`, `PASSWORD_RESET`) | — | Internal | System |
| `token_hash` | text | N | UK | Cryptographic hash of a random ≥ 128-bit token | Secret | System |
| `expires_at` | timestamptz | N | — | Short lifetime (design target 30–60 min for reset) | Internal | System |
| `used_at` | timestamptz | Y | — | Single use; set on consumption | Internal | System |
| `created_at` | timestamptz | N | — | — | Internal | System |

### 1.5 `login_attempts` (accounts)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `identifier_hash` | text | N | IX `(identifier_hash, created_at desc)` | Hashed normalised email; never plaintext | Confidential | System |
| `ip_hash` | text | Y | IX `(ip_hash, created_at desc)` | Hashed or truncated IP | Personal (hashed) | System |
| `outcome` | text | N | CHECK in (`SUCCESS`, `BAD_CREDENTIALS`, `LOCKED`, `INACTIVE`, `MFA_FAILED`) | — | Internal | System |
| `created_at` | timestamptz | N | — | — | Internal | System |

Retention: 30 days for truncated IP/security logs (D-15). Never stores the attempted password.

---

## 2. Events and announcements

### 2.1 `events` (events)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `name` | text | N | — | 1–150 chars | Public | Admin (`event.configure`) |
| `slug` | text | N | UK | Lower-case slug; immutable after schedule publication | Public | Admin before publication |
| `state` | text | N | CHECK in the nine canonical states | Default `DRAFT`; transitions only through the service | Public | System (`event.transition`) |
| `timezone` | text | N | — | Valid IANA zone | Public | Admin |
| `registration_opens_at` | timestamptz | Y | — | Required in `SCHEDULED` | Public | Admin |
| `registration_closes_at` | timestamptz | Y | CHECK ≥ opens | Required before `REGISTRATION_OPEN` | Public | Admin |
| `starts_at` | timestamptz | Y | CHECK < ends_at | Required before `ACTIVE` | Public | Admin |
| `ends_at` | timestamptz | Y | — | Required before `ACTIVE` | Public | Admin |
| `actual_started_at` | timestamptz | Y | — | Recorded on transition to `ACTIVE` | Public | System |
| `closed_at` | timestamptz | Y | — | Definitive late-submission boundary | Public | System |
| `freeze_at` | timestamptz | Y | — | NULL = no event-state freeze; event state `FROZEN` is separate from scoreboard freeze (D-14) | Public | Admin |
| `checkin_opens_at` / `checkin_closes_at` | timestamptz | Y | CHECK ordered | Optional explicit window | Internal | Admin |
| `scoring_mode_default` | text | N | CHECK in (`FIXED`, `DYNAMIC`) | Default `FIXED`; only `fixed` and `logarithmic_decay` strategies enabled (D-03) | Public | Admin |
| `scoreboard_freeze_enabled` | boolean | N | — | Default false; when true hides live leaderboard and live solve feed from competitors and guests while submissions and scoring continue (D-14) | Public | Admin |
| `visibility` | jsonb | N | Validated keys | Public display flags (D-13: display name and university; genuine opt-out) | Public | Admin |
| `rules_text` | text | Y | — | Rendered as text/Markdown | Public | Admin |
| `settings` | jsonb | N | Validated keys | Event configuration (required fields, document upload, etc.) | Internal | Admin |
| `created_at` / `updated_at` | timestamptz | N | — | — | Internal | System |

### 2.2 `announcements` (events)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `event_id` | bigint | N | FK events, IX | — | Internal | System |
| `title` | text | N | — | 1–200 chars | Public | Admin (`announcement.publish`) |
| `body` | text | N | — | Length cap (for example 10,000) | Public | Admin |
| `visibility` | text | N | CHECK in (`PUBLIC`, `PARTICIPANTS`) | Default `PUBLIC` | Public | Admin |
| `published_at` | timestamptz | Y | — | NULL = draft | Public | Admin |
| `published_by_id` | bigint | Y | FK users | — | Internal | System |
| `unpublished_at` | timestamptz | Y | — | Hidden without deletion | Internal | Admin |
| `created_at` / `updated_at` | timestamptz | N | — | — | Internal | System |

---

## 3. Universities and allocations

### 3.1 `universities` (universities)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `name` | text | N | — | 1–150 chars | Public | Admin (`university.manage`) |
| `short_name` | text | N | UK | 1–30 chars, normalised | Public | Admin |
| `type` | text | N | CHECK in (`KIUT`, `OTHER`) | Determines the default allocation template only | Public | Admin |
| `active` | boolean | N | — | Default true; deactivation refused with reservations | Public | Admin |
| `created_at` / `updated_at` | timestamptz | N | — | — | Internal | System |

### 3.2 `university_allocations` (universities)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `event_id` | bigint | N | FK events, UK `(event_id, university_id)` | — | Internal | System |
| `university_id` | bigint | N | FK universities | — | Internal | System |
| `competitor_limit` | integer | Y | CHECK ≥ 0 | NULL = unlimited (guests only under default policy); default copied from template | Confidential (admin), aggregate public | Admin (`allocation.manage`) |
| `guest_limit` | integer | Y | CHECK ≥ 0 | NULL = unlimited | Confidential (admin), aggregate public | Admin |
| `competitor_reserved` | integer | N | CHECK ≥ 0; CHECK limit IS NULL OR reserved ≤ limit | Default 0; only changed by `reserve_slot` / `release_slot` | Confidential | System |
| `guest_reserved` | integer | N | CHECK ≥ 0; CHECK limit IS NULL OR reserved ≤ limit | Same | Confidential | System |
| `updated_at` | timestamptz | N | — | — | Internal | System |

Constants `5`, `10` and "unlimited" exist only in the event creation template and tests, never in capacity logic.

---

## 4. Registration, documents, verification, tickets, check-in

### 4.1 `registrations` (registrations)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | Never exposed as a public id; access checked by ownership/permission | Internal | System |
| `event_id` | bigint | N | FK events, UK `(event_id, user_id)` | — | Internal | System |
| `user_id` | bigint | N | FK users | One application per event | Internal | System |
| `university_id` | bigint | N | FK universities | Must be active and configured for the event | Internal | System |
| `audience` | text | N | CHECK in (`COMPETITOR`, `GUEST`) | Fixed after submission | Internal | System |
| `status` | text | N | CHECK in the eight canonical states; IX `(event_id, status, submitted_at)` | Transitions only through services | Confidential | System |
| `full_name_snapshot` | text | N | — | Snapshot of reviewed name | Personal | Immutable |
| `email_snapshot` | text | N | — | Snapshot of reviewed email | Personal | Immutable |
| `display_name_snapshot` | text | Y | — | Public display name per D-13 | Personal | System |
| `registration_number` | text | Y | UK `(event_id, university_id, registration_number_normalized)` where audience = competitor | Required for competitors; trimmed | Confidential | System (from submitted form) |
| `registration_number_normalized` | text | Y | Part of the unique index | Upper-case, whitespace stripped | Confidential | System |
| `extra_fields` | jsonb | Y | Validated against event field config | Only allow-listed keys stored; college/faculty, department, year of study, academic programme and phone are not accepted by default (D-05) | Personal | System |
| `review_expires_at` | timestamptz | Y | — | Default submitted_at + 72 hours; set for `SLOT_RESERVED` and `UNDER_REVIEW`; expiry releases the slot (D-07) | Internal | System |
| `review_extension_reason` | text | Y | Required when extended | One bounded 48-hour audited extension for exceptional verification delays (D-07) | Internal | System |
| `submitted_at` | timestamptz | Y | — | Server time | Internal | System |
| `decided_at` | timestamptz | Y | — | Server time | Internal | System |
| `decided_by_id` | bigint | Y | FK users | Cannot be the applicant | Internal | System |
| `decision_reason` | text | Y | Required on reject | Shown to applicant | Personal | System |
| `cancelled_at` | timestamptz | Y | — | — | Internal | System |
| `expired_at` | timestamptz | Y | — | Set by the automatic expiry job when `review_expires_at` passes; the slot is released (D-07) | Internal | System |
| `created_at` / `updated_at` | timestamptz | N | — | — | Internal | System |

### 4.2 `registration_documents` (registrations)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `registration_id` | bigint | N | FK registrations, IX | — | Internal | System |
| `document_kind` | text | N | CHECK in (`STUDENT_ID`, `ENROLMENT_PROOF`, `OTHER`) | Allow-list | Personal | System |
| `storage_key` | text | N | UK | Generated key under the private document prefix; never client filename | Confidential | System |
| `original_filename` | text | N | — | Metadata only; sanitised, length capped | Personal | System |
| `content_type` | text | N | — | Determined from file content | Personal | System |
| `size_bytes` | integer | N | CHECK > 0 and ≤ configured cap | Per-kind limit | Internal | System |
| `sha256` | text | N | — | Integrity check | Internal | System |
| `uploaded_at` | timestamptz | N | — | — | Internal | System |
| `retained_until` | timestamptz | Y | — | Event end + 14 days; deletion suspended while a dispute is open (D-15) | Internal | System |
| `deleted_at` | timestamptz | Y | — | Set when the file is deleted and the deletion is audited (D-15) | Internal | System |

### 4.3 `registration_verifications` (registrations)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `registration_id` | bigint | N | FK registrations, IX | — | Internal | System |
| `verification_type` | text | N | CHECK in (`DOCUMENT`, `IDENTITY`, `UNIVERSITY_ENROLMENT`) | — | Internal | System |
| `outcome` | text | N | CHECK in (`PASSED`, `FAILED`, `NEEDS_INFORMATION`) | — | Confidential | Immutable once recorded (correction is a new record) |
| `notes` | text | Y | — | No sensitive data beyond what the review needs | Confidential | Immutable |
| `verified_by_id` | bigint | N | FK users | Holds `registration.review` | Internal | System |
| `verified_at` | timestamptz | N | — | — | Internal | System |

### 4.4 `tickets` (registrations)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | Never exposed to operators | Internal | System |
| `event_id` | bigint | N | FK events, IX | — | Internal | System |
| `registration_id` | bigint | N | FK registrations, partial UK `(event_id, registration_id)` where status in (`ISSUED`, `VALID`, `CHECKED_IN`) | One active ticket per registration | Internal | System |
| `reference` | text | N | UK | Random ≥ 128-bit URL-safe string; opaque; the only QR payload content (plus optional HMAC) | Confidential | Immutable |
| `status` | text | N | CHECK in (`ISSUED`, `VALID`, `CHECKED_IN`, `REVOKED`); `INVALID` is never persisted by a normal transition — it is only a check-in validation result for an unresolvable or unapproved reference | Only via services; stored ticket rows move only between the four lifecycle states | Confidential | System |
| `issued_at` | timestamptz | N | — | Same transaction as approval | Internal | System |
| `first_viewed_at` | timestamptz | Y | — | Sets `VALID` on first view | Internal | System |
| `checked_in_at` | timestamptz | Y | — | Set once; condition for check-in update | Confidential | System |
| `checked_in_by_id` | bigint | Y | FK users | Operator | Internal | System |
| `revoked_at` | timestamptz | Y | — | — | Internal | System |
| `revoked_by_id` | bigint | Y | FK users | — | Internal | System |
| `revoke_reason` | text | Y | — | Reason category + note | Confidential | System |
| `replacement_of_id` | bigint | Y | FK tickets | Links a reissued ticket to the old one; old ticket is revoked first, never reactivated (D-11) | Internal | System |
| `checkin_correction_of_id` | bigint | Y | FK check_ins | Reserved for a Super Administrator–authorised correction after check-in; the original check-in record is preserved (D-11) | Internal | System |

### 4.5 `check_ins` (registrations)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `ticket_id` | bigint | Y | FK tickets, partial UK `(ticket_id)` where outcome = `SUCCESS` | NULL only for an unknown reference probe (no ticket row) | Internal | System |
| `event_id` | bigint | N | FK events, IX `(event_id, created_at)` | Must equal ticket's event | Internal | System |
| `operator_id` | bigint | Y | FK users | Holds `checkin.perform`; NULL for a failed unknown-reference attempt | Internal | System |
| `outcome` | text | N | CHECK in (`SUCCESS`, `ALREADY_CHECKED_IN`, `REVOKED`, `NOT_APPROVED`, `NOT_FOUND`, `CHECKIN_CLOSED`) | — | Confidential | Immutable |
| `device_context` | text | Y | — | Truncated user agent | Internal | System |
| `created_at` | timestamptz | N | — | Server time | Internal | System |

---

## 5. Challenges

### 5.1 `challenge_categories` (challenges)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `event_id` | bigint | N | FK events, UK `(event_id, slug)`, UK `(event_id, name)` | — | Internal | System |
| `name` | text | N | — | 1–80 chars; exact official display name | Public | Admin (`challenge.manage`) |
| `slug` | text | N | Part of unique | Stable official slug (`crypto`, `web`, `pwn`, `forensic`, `osint`, `reversing`, `quantum`, `blockchain`) | Public | Admin |
| `order` | integer | N | CHECK ≥ 0 | Default 0; official display order | Public | Admin |
| `description` | text | N | `""` | Official category scope shown in discovery cards | Public | Admin |
| `order` | smallint | N | `0` | Display order among the eight official categories | Public | Admin |
| `is_active` | boolean | N | `true` | Inactive legacy categories keep challenge history and are not offered to new challenges | Public | Admin |
| `created_at` / `updated_at` | timestamp | N | now | Audit timestamps | Internal | System |

### 5.2 `challenges` (challenges)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `event_id` | bigint | N | FK events, UK `(event_id, slug)` | — | Internal | System |
| `category_id` | bigint | N | FK challenge_categories (`PROTECT`) | Same event as the challenge; API returns display `category` name and `category_slug` | Public | Admin |
| `name` | text | N | — | 1–120 chars | Public | Admin |
| `slug` | text | N | Part of unique | Lower-case slug | Public | Admin before first solve |
| `description` | text | N | — | Length cap; rendered safely | **Competitor-only** (not in guest serialiser) | Admin (audited) |
| `difficulty` | text | N | CHECK in configured scale | Default scale `EASY`, `MEDIUM`, `HARD`, `INSANE` or event-defined | Public | Admin |
| `delivery_type` | text | N | CHECK in (`STATIC`) in the first release | Default `STATIC`; `LIVE` is not enabled in the first release (D-09) | Public | Admin |
| `live_config` | jsonb | Y | Reserved; must be NULL in the first release | Future interactive challenges only (D-09) | Competitor-only | Admin |
| `scoring_mode` | text | N | CHECK in (`FIXED`, `DYNAMIC`) | Default `FIXED` | Public | Admin (`scoring.configure`) |
| `base_points` | integer | N | CHECK > 0 | — | Public | Admin |
| `minimum_points` | integer | Y | CHECK ≥ 0 and ≤ base_points | Required if `scoring_mode = DYNAMIC` | Public | Admin |
| `publication_status` | text | N | CHECK in (`DRAFT`, `PUBLISHED`, `ARCHIVED`) | Default `DRAFT`; on `ARCHIVED`, original attachments are removed from active storage (D-12) | Public | Admin |
| `hint_access_limit` | integer | Y | CHECK ≥ 0 | NULL = no per-challenge hint limit; optional per-challenge hint access limit (D-06) | Public | Admin (`hint.manage`) |
| `available` | boolean | N | — | Default false; publish guard requires a flag | Public | Admin |
| `available_from` / `available_until` | timestamptz | Y | CHECK ordered | Optional window | Public | Admin |
| `solve_count` | integer | N | CHECK ≥ 0 | Derived cache of `solves`; rebuildable | Public | System |
| `created_by_id` | bigint | Y | FK users | — | Internal | System |
| `created_at` / `updated_at` | timestamptz | N | — | — | Internal | System |

### 5.3 `challenge_attachments` (challenges)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | Not a public identifier | Internal | System |
| `challenge_id` | bigint | N | FK challenges, IX | — | Internal | System |
| `storage_key` | text | N | UK | Generated under the private challenge prefix | Confidential | Immutable |
| `original_filename` | text | N | — | Sanitised metadata | Competitor-only | Admin (replace = new row) |
| `content_type` | text | N | — | Checked from bytes | Competitor-only | System |
| `size_bytes` | integer | N | CHECK > 0 and ≤ configured cap | Per-kind limit | Internal | System |
| `sha256` | text | N | — | Integrity check | Internal | System |
| `uploaded_by_id` | bigint | Y | FK users | — | Internal | System |
| `uploaded_at` | timestamptz | N | — | — | Internal | System |

### 5.4 `challenge_hints` (challenges)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `challenge_id` | bigint | N | FK challenges, IX | — | Internal | System |
| `order` | integer | N | UK `(challenge_id, order)` | ≥ 0 | Public (existence) | Admin (`hint.manage`) |
| `text` | text | N | — | Length cap | **Competitor-only after access** | Admin |
| `unlock_rule` | text | N | CHECK in (`FREE`) in the first release | Hints are free; paid/point-deducted rules are not enabled (D-06) | Competitor-only | Admin |
| `cost_points` | integer | Y | Must be NULL in the first release | Reserved for a future paid-hint extension; not used (D-06) | Competitor-only | Admin |
| `visible_after_first_blood` | boolean | N | — | Default false | Internal | Admin |

### 5.5 `hint_unlocks` (challenges)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `hint_id` | bigint | N | FK challenge_hints, UK `(hint_id, user_id)` | One access record per competitor per hint; guests refused (D-06) | Internal | System |
| `user_id` | bigint | N | FK users | Approved competitor for the event | Internal | System |
| `unlocked_at` | timestamptz | N | — | Time of access | Internal | System |
| `actor_id` | bigint | Y | FK users | Administrator for administrative release, else NULL | Internal | System |
| `ledger_entry_id` | bigint | Y | FK score_ledger_entries | Always NULL in the first release: free hints create no ledger entry (D-06); reserved for a future cost path | Internal | System |

Table name `hint_unlocks` is kept for continuity; it stores hint access records. The per-challenge access limit (`challenges.hint_access_limit`) counts rows for the competitor and challenge.

### 5.6 `challenge_flags` (challenges)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `challenge_id` | bigint | N | FK challenges, IX | — | Internal | System |
| `value` | text | N | — | Expected answer; storage form (hashed with configured normalisation, or encrypted/plaintext with strict access) is an implementation decision | **Secret** | Admin (`challenge.flag`), audited without the value |
| `is_primary` | boolean | N | — | Exactly one primary per challenge | Internal | Admin |
| `case_sensitive` | boolean | N | — | Default true | Competitor-only policy | Admin |
| `trim_whitespace` | boolean | N | — | Default true | Competitor-only policy | Admin |
| `prefix_rule` | text | Y | — | Optional required prefix; published in description if used | Public (policy) | Admin |
| `created_by_id` | bigint | Y | FK users | — | Internal | System |
| `created_at` / `rotated_at` | timestamptz | N / Y | — | Rotation is audited | Internal | System |

No read serialiser exists for this table for any role. The admin API returns only metadata (rule flags, count, last rotation), never the value.

### 5.7 `challenge_change_logs` (challenges)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `challenge_id` | bigint | N | FK challenges, IX | — | Internal | System |
| `actor_id` | bigint | N | FK users | — | Internal | System |
| `changed_fields` | jsonb | N | Filtered values: flag values are replaced by `[REDACTED]` | No secrets | Internal | Immutable |
| `created_at` | timestamptz | N | — | — | Internal | System |

---

## 6. Submissions and scoring

### 6.1 `submissions` (submissions)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `event_id` | bigint | N | FK events, IX `(event_id, submitted_at)` | — | Internal | System |
| `challenge_id` | bigint | Y | FK challenges, IX `(challenge_id, user_id, submitted_at)` | NULL only for a request with an unknown challenge reference | Internal | System |
| `user_id` | bigint | N | FK users | From the session | Internal | System |
| `outcome` | text | N | CHECK in (`CORRECT`, `INCORRECT`, `DUPLICATE`, `REJECTED_STATE`, `REJECTED_NOT_ELIGIBLE`, `RATE_LIMITED`, `MALFORMED`) | — | Confidential | System |
| `submitted_value_digest` | text | Y | — | Hashed or truncated; correct values are never stored in plaintext | Secret-adjacent (hashed) | Immutable |
| `request_id` | text | Y | — | Correlation id | Internal | System |
| `source_ip_hash` | text | Y | — | Hashed/truncated IP | Personal (hashed) | System |
| `submitted_at` | timestamptz | N | — | Server clock | Internal | Immutable |

### 6.2 `scoring_rules` (scoring)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `event_id` | bigint | N | FK events, UK `(event_id, challenge_id)` allowing NULL challenge | — | Internal | System |
| `challenge_id` | bigint | Y | FK challenges | NULL = event default | Internal | System |
| `strategy_key` | text | N | CHECK in (`fixed`, `logarithmic_decay`) in the first release | Only fixed and logarithmic decay are enabled (D-03); other strategies are not registered | Public (policy) | Admin (`scoring.configure`) |
| `params` | jsonb | N | Validated by the strategy | For `logarithmic_decay`: `initial_points`, `minimum_points`, `decay_span` (integer ≥ 1); for `fixed`: `initial_points` only | Public (policy) | Admin |
| `rule_version` | text | N | — | Stored in each award's `scoring_context`; later changes do not rewrite historical awards (D-03) | Public (policy) | Admin |
| `retroactive` | boolean | N | — | Always false; exceptional retroactive revaluation creates a separate `RULE_REVALUATION` ledger entry (D-03) | Internal | Admin |
| `updated_by_id` | bigint | Y | FK users | — | Internal | System |
| `updated_at` | timestamptz | N | — | — | Internal | System |

### 6.3 `solves` (scoring)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `event_id` | bigint | N | FK events, IX `(event_id, solved_at desc)` | — | Internal | System |
| `challenge_id` | bigint | N | FK challenges, **UK `(challenge_id, user_id)`** | One solve per competitor per challenge | Public (solve feed) | Immutable |
| `user_id` | bigint | N | FK users | From the session | Internal | Immutable |
| `solved_at` | timestamptz | N | — | Server clock inside the transaction | Public (feed) | Immutable |
| `points_awarded` | integer | N | — | Snapshot of the award at solve time | Confidential (own history) | Immutable |
| `ledger_entry_id` | bigint | N | FK score_ledger_entries, UK | The award entry | Internal | Immutable |

### 6.4 `score_ledger_entries` (scoring)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `event_id` | bigint | N | FK events, IX `(event_id, user_id, created_at)`, `(event_id, challenge_id)` | — | Internal | System |
| `user_id` | bigint | N | FK users | — | Confidential | System |
| `challenge_id` | bigint | Y | FK challenges | NULL for event-level adjustments or bonuses | Internal | System |
| `entry_type` | text | N | CHECK in (`SOLVE`, `ADJUSTMENT`, `PENALTY`, `BONUS`, `REVERSAL`, `RULE_REVALUATION`) | `RULE_REVALUATION` is only for exceptional, separately audited retroactive revaluation (D-03) | Confidential | Immutable |
| `points_delta` | integer | N | CHECK <> 0 | Positive or negative | Confidential | Immutable |
| `cause` | text | N | CHECK in (`SOLVE`, `ADMIN_CORRECTION`, `RULE_REVALUATION`, `FIRST_BLOOD_BONUS`) | `HINT` cause is not used in the first release (free hints, D-06) | Confidential | Immutable |
| `reason` | text | Y | CHECK non-empty when `cause = ADMIN_CORRECTION` | Mandatory for administrative entries; stored verbatim | Confidential | Immutable |
| `actor_id` | bigint | Y | FK users | NULL for system entries | Internal | Immutable |
| `previous_entry_id` | bigint | Y | FK score_ledger_entries | Set for corrections; forms a chain | Internal | Immutable |
| `scoring_context` | jsonb | N | Validated keys | Snapshot of scoring mode, rule version, `solve_count_before`, `initial_points`, `minimum_points`, `decay_span`, computed value and rounding (D-03) | Internal | Immutable |
| `created_at` | timestamptz | N | — | Server clock | Confidential | Immutable |

### 6.5 `first_bloods` (scoring)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `challenge_id` | bigint | N | FK challenges, **partial UK where `voided_at IS NULL`** | At most one active first blood per challenge; voided history kept | Public | System |
| `user_id` | bigint | N | FK users | — | Public per D-13 | System |
| `solve_id` | bigint | N | FK solves, UK | The winning solve | Internal | System |
| `achieved_at` | timestamptz | N | — | Same as the winning solve time | Public | System |
| `voided_at` | timestamptz | Y | — | Audited void; a promoted record is a separate row keyed to the promoted solve | Internal | System |
| `void_reason` | text | Y | — | Required with void | Confidential | System |

**Promotion model:** if first blood is voided, the original row is kept with `voided_at` and a new active row is created pointing at the next valid solve. A partial unique index on `(challenge_id)` where `voided_at IS NULL` enforces one active first blood. The `first_bloods` record of a voided claim is never deleted.

### 6.6 `score_adjustments` (scoring)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `ledger_entry_id` | bigint | N | FK score_ledger_entries, UK | 1:1 with an adjustment-type ledger entry | Internal | System |
| `second_approver_id` | bigint | Y | FK users | Required when the adjustment exceeds 10% of the current leader's score or is made after results are published; cannot be the requester (D-10) | Internal | System |
| `approval_note` | text | Y | — | — | Internal | System |
| `created_at` | timestamptz | N | — | — | Internal | System |

---

## 7. Leaderboard, results and audit

### 7.1 `leaderboard_entries` (leaderboard)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `event_id` | bigint | N | FK events, UK `(event_id, user_id)` | — | Internal | System |
| `user_id` | bigint | N | FK users | — | Internal | System |
| `total_score` | integer | N | CHECK ≥ 0 | Sum of ledger entries | Confidential (public via rank API per D-13) | System (rebuildable) |
| `solved_count` | integer | N | CHECK ≥ 0 | Count of solves | Confidential (public) | System (rebuildable) |
| `last_solve_at` | timestamptz | Y | — | Latest solve (latest activity); not the tie-break input | Confidential (public) | System (rebuildable) |
| `final_total_at` | timestamptz | Y | — | Earlier time at which the competitor reached their final total score; third tie-break key (D-04) | Confidential (public) | System (rebuildable) |
| `internal_rank` | integer | Y | CHECK ≥ 1 | Rank over all competitors including those who opted out of public listing (D-13) | Internal | System (rebuildable) |
| `public_rank` | integer | Y | CHECK ≥ 1 | Consecutive rank over publicly listed competitors only; NULL when opted out or excluded; no gaps or placeholders (D-13) | Confidential (public) | System (rebuildable) |
| `computed_at` | timestamptz | N | — | — | Internal | System |

Index: `(event_id, total_score DESC, solved_count DESC, final_total_at ASC)` for standings (D-04: higher total points, higher number of solves, earlier time at which the competitor reached their final total score).

### 7.2 `leaderboard_exclusions` (leaderboard)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `event_id` | bigint | N | FK events, partial UK `(event_id, user_id)` where `lifted_at IS NULL` | One active exclusion per pair | Internal | System |
| `user_id` | bigint | N | FK users | — | Internal | System |
| `source` | text | N | CHECK in (`ADMIN`, `COMPETITOR_OPT_OUT`) | `ADMIN` = administrative hide/visibility action; `COMPETITOR_OPT_OUT` = public listing opt-out recorded for audit (D-13); the preference lives in `user_profiles.leaderboard_opt_out` | Internal | System |
| `reason` | text | N | — | Mandatory for `ADMIN`; not required for `COMPETITOR_OPT_OUT` | Confidential | System |
| `created_by_id` | bigint | Y | FK users | `leaderboard.manage` for `ADMIN`; NULL for `COMPETITOR_OPT_OUT` | Internal | System |
| `created_at` | timestamptz | N | — | — | Internal | System |
| `lifted_at` | timestamptz | Y | — | NULL while active | Internal | System |
| `lifted_by_id` | bigint | Y | FK users | — | Internal | System |
| `lifted_reason` | text | Y | — | — | Internal | System |

### 7.3 `results_snapshots` (leaderboard)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `event_id` | bigint | N | FK events, UK `(event_id, version)` | — | Internal | System |
| `version` | integer | N | CHECK ≥ 1 | Increments; earlier versions kept | Public | System |
| `payload` | jsonb | N | Validated structure | Standings, solve counts, first-blood records, tie-break rule used; only fields approved for public display | Public | Immutable |
| `published_at` | timestamptz | N | — | — | Public | System |
| `published_by_id` | bigint | N | FK users | `leaderboard.manage` | Internal | System |

### 7.4 `audit_logs` (audit)

| Field | Type | Null | Key / constraint | Validation | Sensitivity | Editable |
|---|---|---|---|---|---|---|
| `id` | bigint | N | PK | — | Internal | System |
| `actor_id` | bigint | Y | FK users | NULL = system | Internal | Immutable |
| `actor_role` | text | Y | — | Permission or system name for context | Internal | Immutable |
| `action_code` | text | N | IX `(action_code, created_at desc)` | Dot name from the code registry | Internal | Immutable |
| `target_type` | text | N | IX `(target_type, target_id)` | e.g. `registration`, `user`, `challenge` | Internal | Immutable |
| `target_id` | text | N | Part of index | Stored as text (opaque ids or integers) | Internal | Immutable |
| `event_id` | bigint | Y | FK events, IX `(event_id, created_at desc)` | NULL for global actions | Internal | Immutable |
| `before_state` | jsonb | Y | Scrubbed | Changed fields only, no secrets | Confidential | Immutable |
| `after_state` | jsonb | Y | Scrubbed | Changed fields only, no secrets | Confidential | Immutable |
| `reason` | text | Y | — | Mandatory for fairness-affecting actions | Confidential | Immutable |
| `request_id` | text | Y | — | Correlation | Internal | Immutable |
| `ip_truncated` | text | Y | — | Hashed or truncated | Personal (hashed) | Immutable |
| `outcome` | text | N | CHECK in (`SUCCESS`, `REFUSED`, `FAILED`) | — | Internal | Immutable |
| `created_at` | timestamptz | N | Part of indexes | Server clock | Internal | Immutable |

---

## 8. Field rules that apply everywhere

| Rule | Detail |
|---|---|
| Enumerations | Values match the canonical lists in [docs/README.md](../README.md). Adding a value requires a migration and a documentation update |
| Personal data snapshots | Registration stores name and email as reviewed; a later profile edit does not change the registration snapshot |
| Secret scrubbing | `audit_logs.before_state/after_state`, `challenge_change_logs.changed_fields`, logs and error responses pass through the scrubbing list |
| Nullable meaning | Every nullable column has a stated meaning in this dictionary; do not use NULL as a silent "unknown" |
| Computed values | `challenges.solve_count`, `leaderboard_entries.*`, `university_allocations.*_reserved` are derived and documented as such |
| Immutability | Columns marked `Immutable` have no application update path; corrections are new rows |

---

## Related documents

- [Database architecture](DATABASE_ARCHITECTURE.md)
- [Entity relationships](ENTITY_RELATIONSHIPS.md)
- [Data integrity rules](DATA_INTEGRITY_RULES.md)
- [Data protection](../security/DATA_PROTECTION.md)
