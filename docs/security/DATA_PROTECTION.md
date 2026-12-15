# Data Protection — KIUT Cyber CTF

Personal data, uploaded documents, retention, backups and privacy rules.

The platform collects data about students. That creates a duty to collect little, protect what is collected, and delete it when it is no longer needed.

---

## 1. Data catalogue

| Data | Category | Why collected | Sensitivity |
|---|---|---|---|
| Full name | Personal | Identify the participant, print on the ticket | Medium |
| Email address | Personal | Account identity, notifications, recovery | Medium |
| Password hash (Argon2id) | Credential | Authentication | High |
| University | Personal (context) | Allocation and reporting | Low |
| University registration number | Identifier | Confirm enrolment, prevent duplicate seats | High |
| College / programme / year | Personal | Confirm eligibility | Medium |
| Student ID number | Identifier | Verification | High |
| Uploaded identification document | Sensitive | Manual verification | Very high |
| Contact phone | Personal | On-site coordination, if enabled | Medium |
| Display name | Personal | Public leaderboard | Medium (public) |
| Ticket reference | Pseudonymous | Venue admission | Medium |
| Check-in timestamp | Behavioural | Venue records | Medium |
| Submission attempts, solve times | Competition data | Scoring and fairness review | Low–medium |
| Source IP (truncated or hashed) | Technical | Abuse detection | Medium |
| Audit entries | Operational | Accountability | Varies |
| Administrator grant records | Operational | Permission accountability | Low |

## 2. Minimisation rules

1. Collect only fields that support verification, participation or event logistics.
2. Do not collect: national ID numbers, home address, date of birth, financial data, social media, health data, or photographs of people (unless the club separately decides otherwise).
3. Do not collect a field "in case it is useful later".
4. Optional fields stay optional and are justified in the form with a short reason where the participant could reasonably ask why.
5. The exact field list is **D-05** and must be approved before the form is built.

## 3. Access to personal data

| Data | Who can read it |
|---|---|
| Own profile and registration | The owner |
| Applicant name, email, university, registration number | `registration.review` |
| Uploaded identification documents | `registration.review` only |
| Contact phone | `registration.review`, venue lead where needed |
| Display name and university | Competitors and guests, per D-13 |
| Other participants' email or identifiers | Nobody except the above |
| Check-in records | `checkin.perform`, `audit.read` |
| Audit log | `audit.read` |

Every administrative read of an identification document is audited (who, which document, when).

## 4. Public display

The leaderboard is public. That means part of a participant's identity is public for the duration of the event.

| Question | Status |
|---|---|
| Is the full name shown, or a display name? | **Open (D-13)** |
| Is the university shown next to the competitor? | Open (D-13) |
| Can a participant opt out of public display and still compete? | Open (D-13) |
| Is the email ever shown publicly? | **No. Never.** |

Recommendation: use a display name chosen by the participant, defaulting to the full name, and show the university name only. Publish the rule in the event rules before registration opens.

## 5. Identification documents

| Control | Requirement |
|---|---|
| Storage | Private storage, separate prefix from challenge files, outside the web root |
| Access | `registration.review` only, through an authenticated endpoint |
| Download | Audited; prefer in-browser viewing |
| Naming | Generated storage key; the client filename is metadata |
| Type validation | Check the content, not only the extension |
| Retention | Deleted after the review window and any dispute period, not kept indefinitely |
| Backup | Document backups inherit the same access restrictions; a backup is not a way to bypass retention |
| Sharing | Not shared with third parties; not sent by email |

A document should be readable by as few people as possible and for as short a time as possible.

## 6. Retention

Retention periods below are a **proposal** (D-15 in [OWNER_DECISIONS.md](../planning/OWNER_DECISIONS.md)); the final periods need owner and club approval.

| Data | Proposed retention | Reason |
|---|---|---|
| Identification documents | 30–60 days after the event, then deleted | Verification is done; keeping them adds risk |
| Registration record (identity data) | Event + 1 year, then anonymised | Dispute handling and reporting |
| Competition records (solves, ledger, results) | Retained; can be anonymised while keeping the result | Result integrity |
| Submission attempts | Event + 90 days | Fair-play review |
| Audit log | Event + 1 year at minimum | Accountability |
| Check-in records | Event + 90 days | Venue reconciliation |
| Account credentials | Until the account is deleted | Authentication |
| Session data | Short, automatic expiry | Security |
| Truncated IPs in logs | 30–90 days | Abuse analysis |

Deletion must include backups within the backup retention window, or the document acknowledges that backup copies expire with the backup cycle.

## 7. Backups and recovery

| Requirement | Detail |
|---|---|
| Point-in-time recovery | PostgreSQL PITR available for the live event |
| Pre-event export | A logical export of competition data before opening |
| Post-event export | A logical export after results publication |
| Restore test | Performed, not assumed, before the first live event |
| Encryption | Backups encrypted at rest and in transit |
| Access | Few people; access recorded |
| Ticket state after restore | A restore can resurrect a ticket that was checked in. The recovery procedure must state how attendance is re-verified. |
| Document backups | Encrypted, same access restrictions, short retention |

Without a working restore, the competition result exists only as long as the database survives. That is not acceptable for a real event.

## 8. Logging and monitoring privacy

| Rule | Detail |
|---|---|
| Never log | Passwords, hashes, session ids, tokens, flag values, document contents, full personal data |
| IP addresses | Truncate or hash where full precision is not needed |
| Request bodies | Not logged in full; only an error code |
| Retained logs | Short retention, restricted access |
| Analytics | Not part of the current requirements. If added later, it must be disclosed and must not collect more than needed. |

## 9. Participant rights and processes

Even though the club is not necessarily subject to a specific regulation, the platform should be able to serve these requests:

| Request | Process |
|---|---|
| "What data do you hold about me?" | Export the participant's own data from the account screen or by an audited administrative action |
| "Correct my data" | Editable profile fields; verification data corrections handled by an administrator |
| "Delete my account" | Anonymise identity fields, keep competition records required for result integrity, document what remains |
| "Why was I rejected?" | The rejection reason is part of the notification |

## 10. Security of processing

| Control | Requirement |
|---|---|
| Transport | HTTPS only |
| Access | Least privilege, audited |
| Storage | Database access restricted; files in private storage |
| Credentials | Environment variables; never in the repository |
| Third parties | Email delivery only, with the minimum data required |
| Device risk | Administrator workstations are the main exposure for document review; MFA and short sessions reduce it |

## 11. What must be decided

| Topic | Owner |
|---|---|
| Exact registration fields | D-05 |
| Public display rules | D-13 |
| Formal retention periods and the deletion procedure | Project owner |
| Whether a privacy notice is published and its wording | Project owner |
| Whether identification documents are required at all, or only a registration number | D-05 |

## Related documents

- [Registration and verification](../modules/REGISTRATION_AND_VERIFICATION.md)
- [Tickets and check-in](../modules/TICKETS_AND_CHECK_IN.md)
- [Database design](../architecture/DATABASE_DESIGN.md) §10
- [Security architecture](SECURITY_ARCHITECTURE.md)
