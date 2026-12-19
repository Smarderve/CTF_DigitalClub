# Data Protection — KIUT Cyber CTF

Personal data, uploaded documents, retention, backups and privacy rules.

The platform collects data about students. That creates a duty to collect little, protect what is collected, and delete it when it is no longer needed.

**Status:** decisions **D-05** (reduced fields), **D-13** (public leaderboard privacy) and **D-15** (retention) are accepted (2026-12-15). **Legal note:** this policy has **not** been legally validated. Tanzanian privacy and data-protection obligations must be reviewed before collecting personal data or launching the platform.

---

## 1. Data catalogue

| Data | Category | Why collected | Sensitivity |
|---|---|---|---|
| Full name | Personal | Identify the participant, display on the leaderboard by default (changeable), ticket | Medium |
| Email address | Personal | Account identity, notifications, recovery | Medium |
| Password hash (Argon2id) | Credential | Authentication | High |
| University | Personal (context) | Allocation, reporting, public leaderboard | Low–medium (public unless opted out) |
| Student ID / university registration number (competitor only) | Identifier | Confirm enrolment, prevent duplicate seats | High |
| Uploaded identification document | Sensitive | Manual verification, only when the event specifically requires it (D-05) | Very high |
| Display name | Personal | Public leaderboard | Medium (public unless opted out) |
| Ticket reference | Pseudonymous | Venue admission | Medium |
| Check-in timestamp | Behavioural | Venue records | Medium |
| Submission attempts, solve times | Competition data | Scoring and fairness review | Low–medium |
| Source IP (truncated or hashed) | Technical | Abuse detection | Medium |
| Audit entries | Operational | Accountability | Varies |
| Administrator grant records | Operational | Permission accountability | Low |

Not collected by default (D-05): college or faculty, department, year of study, academic programme, phone number. Also not collected: national ID numbers, home address, date of birth, financial data, social media, health data, photographs of people.

## 2. Minimisation rules

1. Collect only fields that support verification, participation or event logistics.
2. Competitor registration collects: full name, email address, password, university, student ID or registration number, required consent (D-05).
3. Guest registration collects: full name, email address, password, university, required consent (D-05).
4. An identity document is requested only when an event specifically requires it.
5. Do not collect a field "in case it is useful later".
6. Optional fields stay optional and are justified in the form with a short reason where the participant could reasonably ask why.
7. How a person without a university registers is open decision **D-16**; do not invent a path.

## 3. Access to personal data

| Data | Who can read it |
|---|---|
| Own profile and registration | The owner |
| Applicant name, email, university, registration number | `registration.review` |
| Uploaded identification documents | `registration.review` only |
| Display name and university | Public leaderboard, unless the competitor opted out (D-13) |
| Other participants' email or identifiers | Nobody except the above |
| Check-in records | `checkin.perform`, administrators with `audit.read` (Super Administrator, Auditor) |
| Audit log | `audit.read` only (Super Administrator and Auditor, D-10) |

Every administrative read of an identification document is audited (who, which document, when). Document deletion is audited too. Document contents never appear in application logs.

## 4. Public display (D-13 accepted)

| Question | Rule |
|---|---|
| Name shown | Display name, which defaults to the full name and can be changed |
| University shown | Yes |
| Can a competitor opt out of public listing and still compete? | Yes — excluded from the public leaderboard and public solve feed, visible to authorised administrators, continues in internal scoring and records without losing points or standing |
| Public rank presentation | Public ranks are consecutive over publicly listed competitors only; no gap or placeholder reveals an opted-out competitor |
| Is the email ever shown publicly? | **No. Never.** |

Public leaderboard identity: rank, display name, university, score, number of solves, first-blood indicator where relevant, solve order and relative event timing where relevant. Never public: email addresses, passwords, student/registration numbers, identity documents, IP addresses, session information, audit records, flag guesses or submission contents. The rule is published in the event rules before registration opens.

## 5. Identification documents

| Control | Requirement |
|---|---|
| Requirement | Only when an event specifically requires it (D-05) |
| Storage | Private storage, separate prefix from challenge files, outside the web root |
| Access | `registration.review` only, through an authenticated endpoint |
| Download | Audited; prefer in-browser viewing |
| Naming | Generated storage key; the client filename is metadata |
| Type validation | Check the content, not only the extension |
| Retention | **14 days after the event**, unless a dispute is open (D-15) |
| Logs | Document contents never written to application logs |
| Backup | Document backups inherit the same access restrictions; backups expire under the documented backup-retention cycle; a restore re-applies outstanding deletion requirements |
| Sharing | Not shared with third parties; not sent by email |

## 6. Retention (D-15 accepted)

| Data category | Retention |
|---|---|
| Uploaded identity documents | 14 days after the event, unless a dispute is open |
| Registration identity data | Event end + 1 year, then anonymize where possible |
| Submission attempts | Event end + 90 days |
| Check-in records | Event end + 90 days |
| Audit logs | Event end + 1 year minimum |
| Truncated IP/security logs | 30 days |
| Competition results and score ledger | Retain as official records; anonymize personal identifiers when no longer needed |

Rules:

1. Identity-document access is restricted; document access and deletion are audited.
2. Document contents never appear in application logs.
3. An open dispute suspends the relevant deletion until the dispute is closed; the suspension and its end are recorded.
4. Backup copies expire under a documented backup-retention cycle (the cycle period is stated in the operations runbook and privacy notice).
5. When restoring backups, reapply outstanding deletion requirements.
6. Publish these retention periods in the privacy notice before registration opens.
7. **Legal note:** this policy is not legally validated; Tanzanian privacy and data-protection obligations must be reviewed before collecting personal data or launching.

## 7. Backups and recovery

| Requirement | Detail |
|---|---|
| Point-in-time recovery | PostgreSQL PITR available for the live event |
| Pre-event export | A logical export of competition data before opening |
| Post-event export | A logical export after results publication |
| Restore test | Performed, not assumed, before the first live event |
| Encryption | Backups encrypted at rest and in transit |
| Access | Few people; access recorded |
| Ticket state after restore | A restore can resurrect a ticket that was checked in. The recovery procedure must state how attendance is re-verified (INT-78). |
| Document backups | Encrypted, same access restrictions, expire under the documented backup-retention cycle |
| Deletions after restore | Re-apply outstanding deletion requirements after any restore |

Without a working restore, the competition result exists only as long as the database survives. That is not acceptable for a real event.

## 8. Logging and monitoring privacy

| Rule | Detail |
|---|---|
| Never log | Passwords, hashes, session ids, tokens, flag values, document contents, full personal data |
| IP addresses | Truncate or hash where full precision is not needed; truncated IP/security logs kept 30 days (D-15) |
| Request bodies | Not logged in full; only an error code |
| Retained logs | Short retention, restricted access |
| Analytics | Not part of the current requirements. If added later, it must be disclosed and must not collect more than needed. |

## 9. Participant rights and processes

The platform should be able to serve these requests, and Tanzanian obligations must be reviewed to confirm the legal process:

| Request | Process |
|---|---|
| "What data do you hold about me?" | Export the participant's own data from the account screen or by an audited administrative action |
| "Correct my data" | Editable profile fields; verification data corrections handled by an administrator |
| "Delete my account" | Anonymize identity fields, keep competition results/ledger as official records with identifiers anonymized where no longer needed, document what remains |
| "Why was I rejected?" | The rejection reason is part of the notification |

## 10. Security of processing

| Control | Requirement |
|---|---|
| Transport | HTTPS only |
| Access | Least privilege, audited |
| Storage | Database access restricted; files in private storage |
| Credentials | Environment variables; never in the repository |
| Third parties | Email delivery only, with the minimum data required |
| Device risk | Administrator workstations are the main exposure for document review; MFA for every administrator and short sessions reduce it |

## 11. Decision status and remaining items

| Topic | Status |
|---|---|
| Registration fields | D-05 accepted (reduced list) |
| Public display rules | D-13 accepted (display name + university, genuine opt-out) |
| Retention periods | D-15 accepted (table in §6) |
| Privacy notice wording and publication before registration opens | Owner/operations task |
| Backup-retention cycle | Operations task (document the period; apply on restore) |
| Tanzanian privacy/data-protection legal review | **External prerequisite — not done** |
| Registration without a university | **Open (D-16)** |

## Related documents

- [Registration and verification](../modules/REGISTRATION_AND_VERIFICATION.md)
- [Tickets and check-in](../modules/TICKETS_AND_CHECK_IN.md)
- [Database design](../architecture/DATABASE_DESIGN.md) §10
- [Security architecture](SECURITY_ARCHITECTURE.md)
- [DECISION_REGISTER.md](../planning/DECISION_REGISTER.md)
