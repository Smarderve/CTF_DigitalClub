# ADR-010 — Administrative Permission Model

| Field | Value |
|---|---|
| ADR number | 010 |
| Title | Administrative permission model and role bundles |
| Status | **Accepted** — approved by the project owner as decision **D-10** on 2026-12-15 |
| Date | 2026-12-15 |
| Decision owner | Project owner |
| Related | [Roles and permissions](../product/USER_ROLES_AND_PERMISSIONS.md), [Authorization design](../security/AUTHORIZATION_DESIGN.md), [Administration module](../modules/ADMINISTRATION.md), [Decision register](../planning/DECISION_REGISTER.md) D-10 |

---

## Context

The administrative system has 22 modules: event configuration, allocations, registration review and decisions, identity verification, challenge and category management, file and flag management, scoring configuration and adjustments, submission and first-blood monitoring, leaderboard and final results, announcements, tickets, check-in, audit and permission administration.

The brief requires a flexible permission model with role separation and least privilege, and says not to assume every administrator has unrestricted access.

### History of role names

Earlier Task 01 documents contained two different role lists (eight roles in `USER_ROLES_AND_PERMISSIONS.md`, five in `ADMINISTRATION.md`) over the same 20 permission codes. D-10 resolved this: the permission codes are the enforcement unit, and the eight canonical bundles below are the accepted role set.

## Options considered

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| A. Single `is_admin` flag | Every administrator can do everything | Simple | No least privilege; violates the requirement |
| B. Fixed roles, hard-coded permissions | A small fixed set of roles in code | Easy to explain | Changing a boundary needs a code change; cannot be scoped |
| **C. Permission-based grants with named role bundles (accepted)** | 20 permission codes; grants are `AdministratorPermission` rows (global or event-scoped); roles are named bundles expanded into grants when assigned | Least privilege; revocable at next request; event-scoped; roles are presets; no role table needed for authorisation | Slightly more UI work to show grants |
| D. Full attribute-based policy engine | Rules combining attributes, time, object state | Very flexible | Overengineered; hard to audit and test |

## Decision

**Option C is ACCEPTED: permission-code authorisation with eight named role bundles.**

1. **20 permission codes** (`area.action`): `event.configure`, `event.transition`, `university.manage`, `allocation.manage`, `registration.review`, `registration.decide`, `participant.manage`, `challenge.manage`, `challenge.file`, `challenge.flag`, `hint.manage`, `scoring.configure`, `scoring.adjust`, `submission.monitor`, `leaderboard.manage`, `announcement.publish`, `ticket.manage`, `checkin.perform`, `audit.read`, `admin.manage`.
2. **Grants are data**: `administrator_permissions` rows with `user`, `permission_code`, `event_id` (NULL = global), `granted_by`, `granted_at`, `revoked_at`. Authorisation checks read active rows per request. Roles are named bundles expanded into grants; no separate authorisation role table.
3. **Eight role bundles (canonical mapping):**

| Role bundle | Permission codes |
|---|---|
| Super Administrator | `admin.manage`, `audit.read`, `event.configure`, `event.transition`, `university.manage`, `allocation.manage`, `participant.manage`, `announcement.publish`, `leaderboard.manage`, `ticket.manage` |
| Competition Manager | `event.configure`, `event.transition`, `university.manage`, `allocation.manage`, `announcement.publish`, `submission.monitor`, `leaderboard.manage` |
| Registration Verifier | `registration.review` |
| Registration Approver | `registration.review`, `registration.decide` |
| Challenge Manager | `challenge.manage`, `challenge.file`, `hint.manage` |
| Scoring Administrator | `scoring.configure`, `scoring.adjust`, `submission.monitor`, `leaderboard.manage` |
| Venue Check-in Operator | `checkin.perform` |
| Auditor | `audit.read` |

`challenge.flag` is not included in any bundle; it is granted individually by a Super Administrator where flag custody is assigned. Sensitive permissions (`challenge.flag`, `scoring.adjust`, `admin.manage`) are not granted merely because a user is an administrator.

4. **Rules (accepted):**
   - An administrator may hold multiple role bundles.
   - Only Super Administrators (holders of `admin.manage`) may grant or revoke administrative roles or permissions.
   - Verification and approval are separate responsibilities (separate verifier and approver bundles).
   - Administrators must not approve or decide their own registration, adjust their own score, or grant themselves permissions.
   - MFA is mandatory for every administrator.
   - `audit.read` is restricted to Super Administrator and Auditor.
   - Every score adjustment requires a reason and an audit record.
   - **Sensitive score adjustments:** a second authorised approval is required for (a) adjustments exceeding 10% of the current leader's score and (b) any adjustment made after results have been published. The requester cannot approve their own request.
   - Revocation takes effect at the next request; security-critical revocation may invalidate the target's sessions.
   - Every grant/revoke and every privileged action is audited.
   - One initial system superuser is created by a management command outside the normal API path; its actions are still audited.
5. **Not all bundles must be populated on day one:** the permission model and codes are implemented once; the role presets are assignable as needed.

## Rationale

- Permission-based checks with role presets satisfy least privilege, separation of duties, event scoping and immediate revocation.
- No separate role table keeps the source of truth single: the active grants decide access.
- The model matches the 22 admin modules and the endpoint matrix in [API_PERMISSIONS.md](../api/API_PERMISSIONS.md).

## Consequences

- Positive: least privilege; granular event-scoped grants; clear audit; no code change to adjust a person's access.
- Negative: the permission administration UI must exist for `admin.manage`; staff onboarding needs a deliberate grant step; flag custody needs an explicit grant.
- Neutral: the role presets can be stored as a small code constant list or a configuration table later; they do not change the grant rows.

## Security implications

- A single `is_admin` flag is not used for authorisation.
- Self-grant, self-decision and self-adjustment are refused in services, not only in the UI.
- `challenge.flag` and `scoring.adjust` are the most sensitive codes; the Super Administrator does not inherit them by default.
- MFA is required for every administrator account before privileged actions.
- All grants and privileged actions are audited with actor, target, previous and new state.

## Alternatives rejected

- **A (single flag):** violates least privilege.
- **B (fixed hard-coded roles):** inflexible and cannot be event-scoped.
- **D (ABAC engine):** overengineered; harder to reason about and test.

---

## Related documents

- [Roles and permissions](../product/USER_ROLES_AND_PERMISSIONS.md)
- [Authorization design](../security/AUTHORIZATION_DESIGN.md)
- [Administration module](../modules/ADMINISTRATION.md)
- [API permissions](../api/API_PERMISSIONS.md)
- [Decision register](../planning/DECISION_REGISTER.md) D-10
