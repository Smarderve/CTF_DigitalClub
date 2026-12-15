# ADR-010 — Administrative Permission Model

| Field | Value |
|---|---|
| ADR number | 010 |
| Title | Administrative permission model and role bundles |
| Status | **Pending approval** — recommendation only; decision ID **D-10** |
| Date | 2026-12-15 |
| Decision owner | Project owner |
| Related | [Roles and permissions](../product/USER_ROLES_AND_PERMISSIONS.md), [Authorization design](../security/AUTHORIZATION_DESIGN.md), [Administration module](../modules/ADMINISTRATION.md), [Decision register](../planning/DECISION_REGISTER.md) D-10 |

---

## Context

The administrative system has 22 modules: event configuration, allocations, registration review and decisions, identity verification, challenge and category management, file and flag management, scoring configuration and adjustments, submission and first-blood monitoring, leaderboard and final results, announcements, tickets, check-in, audit and permission administration.

The brief requires a flexible permission model with role separation and least privilege, and says not to assume every administrator has unrestricted access. Precise role names and boundaries are undecided (D-10). The brief gives proposed roles: super administrator, competition manager, registration verifier, challenge manager, scoring administrator, venue check-in operator. Those are examples, not confirmed names.

### Note on inconsistent role names in earlier documents

The Task 01 documents contain two different role lists:

- [USER_ROLES_AND_PERMISSIONS.md](../product/USER_ROLES_AND_PERMISSIONS.md) §5.2: Event Owner, Event Administrator, Registration Verifier, Registration Approver, Challenge Author, Scorekeeper, Venue Operator, Auditor (8 roles).
- [ADMINISTRATION.md](../modules/ADMINISTRATION.md) §6 and the decision register mention five: Event Administrator, Registration Reviewer, Challenge Author, Check-in Operator, Auditor.

The permission codes themselves are consistent (20 codes). This ADR proposes **one canonical bundle list** (below) that maps the earlier names; the owner chooses the final names in D-10. The existing documents are updated to point to this ADR for the canonical proposal.

## Options considered

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| A. Single `is_admin` flag | Every administrator can do everything | Simple | No least privilege; one compromised or careless admin session can alter flags, scores, registrations and audit; violates the requirement |
| B. Fixed roles, hard-coded permissions | A small fixed set of roles with fixed permission sets in code | Easy to explain | Changing a boundary needs a code change; cannot scope to an event; conflicts with "decomposed, revocable" model |
| **C. Permission-based grants with named role bundles (chosen)** | 20 permission codes; grants are `AdministratorPermission` rows (global or event-scoped); roles are named bundles expanded into grants when assigned | Least privilege; revocable at next request; event-scoped; roles are convenient presets; no role table needed for authorisation | Slightly more UI work to show grants; owners must assign per person |
| D. Full attribute-based policy engine | Rules combining attributes, time, object state | Very flexible | Overengineered for this product; hard to audit and test |

## Decision (recommended, pending approval)

Adopt **Option C**:

1. **20 permission codes** (`area.action`): `event.configure`, `event.transition`, `university.manage`, `allocation.manage`, `registration.review`, `registration.decide`, `participant.manage`, `challenge.manage`, `challenge.file`, `challenge.flag`, `hint.manage`, `scoring.configure`, `scoring.adjust`, `submission.monitor`, `leaderboard.manage`, `announcement.publish`, `ticket.manage`, `checkin.perform`, `audit.read`, `admin.manage`.
2. **Grants are data**: `administrator_permissions` rows with `user`, `permission_code`, `event_id` (NULL = global), `granted_by`, `granted_at`, `revoked_at`. Authorisation checks read active rows per request. Roles are named bundles expanded into grants; no separate authorisation role table.
3. **Canonical proposed role bundles** (names and mapping up to the owner):

| Proposed role | Permissions | Covers earlier names |
|---|---|---|
| Super administrator | `admin.manage` + event/university/allocation/participant/announcement/leaderboard/audit permissions; **not automatically** `challenge.flag` or `scoring.adjust` unless granted | Event Owner |
| Competition manager | `event.configure`, `event.transition`, `university.manage`, `allocation.manage`, `announcement.publish`, `submission.monitor`, `leaderboard.manage` | Event Administrator |
| Registration verifier | `registration.review` | Registration Verifier (read only) |
| Registration approver | `registration.review`, `registration.decide` | Registration Approver |
| Challenge manager | `challenge.manage`, `challenge.file`, `hint.manage` (add `challenge.flag` only if flag custody is not separated) | Challenge Author |
| Scoring administrator | `scoring.configure`, `scoring.adjust`, `leaderboard.manage`, `submission.monitor` | Scorekeeper |
| Venue check-in operator | `checkin.perform` | Venue Operator |
| Auditor | `audit.read` | Auditor |

4. **Rules**:
   - No self-grant and no self-action: an administrator cannot decide their own registration, adjust their own score or grant themselves a permission.
   - Two-person approval for score corrections above a configured threshold (proposed; threshold is configuration).
   - Flag access (`challenge.flag`) is separate from `challenge.manage`.
   - Revocation takes effect at the next request.
   - Every grant/revoke and every privileged action is audited.
   - One initial system superuser is created by a management command outside the normal API path; its actions are still audited.
5. **Not all roles are needed immediately**: the permission model and the codes are implemented once; the role presets are UI conveniences and can be introduced as needed. The solution does not assume all eight roles exist on day one.

This is a **recommendation**, not an approved decision.

## Rationale

- Permission-based checks with role presets satisfy least privilege, separation of duties, event scoping and immediate revocation.
- No separate role table keeps the source of truth single: the active grants decide access.
- The model already matches the 22 admin modules and the endpoint matrix in [API_PERMISSIONS.md](../api/API_PERMISSIONS.md).
- It is simple to test: each endpoint has a required code or "any administrator" check.

## Consequences

- Positive: least privilege; granular event-scoped grants; clear audit; easy to adapt when the owner renames or splits roles; no code change to adjust a person's access.
- Negative: the permission administration UI must exist for `admin.manage`; staff onboarding needs a deliberate grant step; role naming must be fixed in documentation.
- Neutral: the role presets can be stored as a small code constant list or a configuration table later; they do not change the grant rows.

## Security implications

- A single `is_admin` flag is not used for authorisation.
- Self-grant, self-decision and self-adjustment are refused in services, not only in the UI.
- `challenge.flag` and `scoring.adjust` are the most sensitive codes; the super administrator does not inherit them by default.
- Revocation is immediate because permissions are read per request; security-critical revocation may invalidate the target's sessions.
- MFA is required before any privileged action.
- All grants and privileged actions are audited with actor, target, previous and new state.

## Alternatives rejected

- **A (single flag):** violates least privilege and the requirement for separated responsibilities.
- **B (fixed hard-coded roles):** inflexible and cannot be event-scoped or changed without a deployment.
- **D (ABAC engine):** overengineered; harder to reason about and test.

## Approval required

The project owner must confirm D-10:

1. The final role names and the permission codes each role holds.
2. Whether the super administrator holds all permissions or only administration/configuration permissions.
3. Whether flag custody is separated from challenge management.
4. Whether the two-person threshold for score corrections is adopted and at what value.
5. That the model uses permission grants (with roles as presets) rather than fixed hard-coded roles.

---

## Related documents

- [Roles and permissions](../product/USER_ROLES_AND_PERMISSIONS.md)
- [Authorization design](../security/AUTHORIZATION_DESIGN.md)
- [Administration module](../modules/ADMINISTRATION.md)
- [API permissions](../api/API_PERMISSIONS.md)
- [Decision register](../planning/DECISION_REGISTER.md) D-10
