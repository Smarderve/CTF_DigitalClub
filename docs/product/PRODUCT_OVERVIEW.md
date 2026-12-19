# Product Overview — KIUT Cyber CTF

**Status of this document:** describes the product intent. It contains confirmed requirements only where marked. Open questions are marked and tracked in the [decision register](../planning/DECISION_REGISTER.md).

---

## 1. Problem

KIUT Digital Club runs cybersecurity competitions. Running a competition properly needs more than a set of challenges and a scoreboard:

- Participants must be **verified** and belong to recognised universities with **limited seats**.
- Challenge content, hints and files must be **restricted** to approved competitors who are actually competing.
- Scores must be **trustworthy**. A competitor must not be able to claim points they did not earn, and the final result must be defensible.
- Spectators and club stakeholders want to **follow** the competition without gaining access to challenge content.
- The physical event needs **attendance control** at the venue.
- Organisers need **records**: who registered, who was approved, who attended, who solved what and when, and which administrator changed what.

Generic tools cover some of this. They do not cover KIUT Digital Club's registration and quota policy, its approval process, its QR venue check-in or its combined competitor and guest audience.

## 2. Product

**KIUT Cyber CTF** is a web platform that runs a complete Capture The Flag competition end to end:

1. Publish the event and open registration.
2. Accept competitor and guest registrations with university allocation limits.
3. Verify and approve participants.
4. Open the competition and deliver challenges.
5. Validate flag submissions and score them.
6. Show a live leaderboard to competitors and spectators.
7. Check attendees in at the venue with QR tickets.
8. Close the competition, verify results and publish them.

## 3. Audience

| Audience | What they need from the platform |
|---|---|
| **Competitors** (students, individual play) | Fast access to challenges, clear submission feedback, an honest scoreboard, a personal progress view, an event ticket |
| **Guests / spectators** | Public event information, live standings and solve activity, announcements, an event ticket |
| **Administrators** (organisers, verifiers, moderators, event staff) | Control over the whole event, including configuration, approvals, challenges, scoring and check-in, with an audit trail |
| **KIUT Digital Club as institution** | A credible, secure competition that produces a defensible result, with data that can be reviewed afterwards |

## 4. Product principles

These principles shape every feature. They are confirmed.

| # | Principle | What it means in practice |
|---|---|---|
| P1 | **The backend is authoritative** | Identity, role, competition state, eligibility, flag correctness, points, rank and first blood are computed on the server. Client-supplied values are ignored. |
| P2 | **Least privilege** | Each role sees and does the minimum it needs. Administrator rights are split, not monolithic. |
| P3 | **Guests and competitors are different products** | The guest experience is a purpose-built spectator dashboard, not the competitor dashboard with parts removed. |
| P4 | **Scarcity is enforced safely** | University seats are limited and reserved atomically. Simultaneous registrations cannot oversell a university. |
| P5 | **History is preserved** | Solve records, score ledger entries, approvals and administrative actions are append-only where integrity matters. |
| P6 | **Rules are data, not code** | Quotas, scoring configuration, competition schedules and hint rules are stored configuration that administrators can change, not constants in the source. |
| P7 | **Independence** | The platform has its own code, database, authentication and administration. It does not depend on the Digital Club website. |
| P8 | **Real competition, not a demo** | Deadlines, states, validation and audits are designed for a live event with real participants. |

## 5. Scope

### 5.1 In scope

- Event-specific registration and accounts for competitors and guests.
- University records with configurable competitor and guest quotas.
- Hybrid approval: automatic slot reservation, then manual administrator review.
- Identity information collection and verification.
- Challenge categories, challenges, attachments, hints and flags.
- Static challenges (downloadable files) and live challenges (interactive targets), documented as separate delivery models.
- Flag submission with server-side validation.
- Hybrid scoring (fixed and dynamic values), score ledger, administrative corrections with audit.
- First-blood detection.
- Leaderboard for competitors and spectators, with final results.
- QR tickets and single-use venue check-in.
- Administration dashboard with separated administrative permissions.
- Audit logging of administrative and security-relevant activity.
- Competition announcements.

### 5.2 Out of scope (current requirements)

- **Team competition.** Competitors play individually. Team models, team invites and team scoring are not part of the current requirements.
- **Public internet-hosted multi-tenant CTFs.** The platform is built for KIUT Digital Club events.
- Live challenge targets and infrastructure are not in the first release (D-09: static challenges only); future live delivery is a documented integration point only.
- Payment processing.
- Mobile native applications.
- Integration with the existing Digital Club website (SSO, shared accounts, shared database).
- Hosting or deployment architecture. This documentation does not choose a hosting model.

## 6. Relationship with the Digital Club website

The CTF platform is **associated** with KIUT Digital Club as its organising institution, and is **technically independent** from the Digital Club website.

| Aspect | Decision |
|---|---|
| Codebase | Separate repository (this one) |
| Backend | Its own Django project |
| Database | Its own PostgreSQL database |
| Authentication | Its own accounts. Competitors do not log in with Digital Club accounts. |
| Competition data | Owned by this platform |
| Shared code | None |
| Shared sessions | None |

## 7. Reference platforms

CTFd, Hack The Box, TryHackMe and CTFzone are studied to understand what competitors expect: category browsing, point values, solve counts, first blood, hints, scoreboards and challenge delivery. They are **references for functionality and experience**. Their interfaces and implementations are not to be copied. D-01 is accepted: the CTF engine is custom Django in this repository, with no CTFd integration.

## 8. What "done" looks like for a first release

A first release is usable for a real event when all of the following hold:

1. A competitor can register for the event, be approved by an administrator, log in, see only published challenges, submit a flag, and see their score and rank update.
2. A guest can register, be approved, log in, and see public challenge metadata, the leaderboard and solve activity — while every attempt to reach descriptions, hints, files or submission endpoints fails with an authorization error on the backend.
3. An administrator can configure the event and quotas, approve or reject registrations, create and publish challenges with flags and files, monitor submissions, correct a score with a recorded reason, and view the audit log.
4. Every approved attendee has a QR ticket that can be checked in exactly once.
5. Security tests listed in [SECURITY_TESTING.md](../security/SECURITY_TESTING.md) pass, including guest isolation and concurrent-quota tests.

## 9. Current status

Documentation and foundation stage. No application code, database or infrastructure exists. See the [roadmap](../planning/ROADMAP.md).

## Related documents

- [Requirements](REQUIREMENTS.md)
- [User roles and permissions](USER_ROLES_AND_PERMISSIONS.md)
- [User flows](USER_FLOWS.md)
- [Competition lifecycle](COMPETITION_LIFECYCLE.md)
- [System architecture](../architecture/SYSTEM_ARCHITECTURE.md)
