# ADR-002 — CTF Engine: Custom Django Engine vs CTFd Integration

| Field | Value |
|---|---|
| ADR number | 002 |
| Title | CTF engine: custom Django engine versus Django + CTFd integration |
| Status | **Pending approval** — recommendation only; decision ID **D-01** |
| Date | 2026-12-15 |
| Decision owner | Project owner |
| Related | [Decision register](../planning/DECISION_REGISTER.md) D-01, [Integration architecture](../architecture/INTEGRATION_ARCHITECTURE.md) §9, [Backend design](../architecture/BACKEND_DESIGN.md) |

---

## Context

The platform must support event-specific registration with university quotas, identity verification, guest spectators, QR tickets, guest isolation, hybrid fixed/dynamic scoring, first blood authority, a ledger and an audit trail. The project brief lists ten proposed Django applications and names CTFd, Hack The Box, TryHackMe and CTFzone as **references for functionality and experience**, not implementations to copy.

Two directions are under consideration:

- **A.** Build the CTF features in the custom Django application (this repository).
- **B.** Use Django for registration, accounts, events and administration, and integrate CTFd for challenge delivery, submissions and scoring.

## Options considered

| Criterion | A. Custom Django engine | B. Django + CTFd | C. Hybrid (Django custom + CTFd via plugin/API) |
|---|---|---|---|
| Architecture complexity | One application, one database, one identity | Two applications, two databases, two identities, an integration bridge | Highest: both of the above plus sync logic |
| Customisation | Full control of models, permissions, UI, scoring strategies | Limited to CTFd's extension points | Limited on the CTFd side |
| Registration integration | Native: registration, quotas, role resolution in one backend | Bridge needed to map Django users/registrations to CTFd accounts or teams | Bridge + partial duplication |
| Guest/spectator restrictions | Enforced in our serialisers; guest payload has no description/hints/files | Must be sculpted through CTFd's API and a proxy; CTFd is built around participants, so hiding content needs extra work | Same as B |
| Challenge management | Full model including static + live delivery types, hints rules, publication vs availability gates | CTFd challenge types and its own admin UI; our "competition configuration" and "guest metadata" requirements diverge from CTFd's model | Mixed admin surface (two panels) |
| Scoring compatibility | Pluggable strategies, append-only ledger, exact first-blood concurrency control in PostgreSQL | CTFd owns scoring and its own DB; our ledger becomes a mirror of CTFd events; first-blood semantics are CTFd's | Mirror of CTFd events plus local rules |
| First-blood handling | Conditional claim + unique constraint in our transaction | CTFd's own behaviour; our corrections and audit would reference an external record | Complex reconciliation |
| API integration | Our API is the only contract | CTFd REST API exists, but identity, permissions and data shapes differ; versioning/authentication to be bridged | Plugin code runs inside CTFd (Flask) and is subject to its plugin interface stability |
| Security boundaries | One trusted core; flags never leave it | Two security perimeters; a compromise of either affects the result; shared secrets between them | Two perimeters + plugin code |
| Maintenance | One codebase, one release | Two products to patch and upgrade; CTFd upgrade may break the bridge | Most maintenance |
| Long-term independence | Full | Dependency on an external product and its upgrade path | Same, plus custom plugin upkeep |

### Facts about CTFd from its official documentation

- CTFd is a Flask application. Its plugin interface loads Python code into the CTFd process (`load(app)`), and the official docs state that the interface is still under development and can change ([CTFd plugin docs](https://docs.ctfd.io/docs/plugins/overview)).
- CTFd custom webhooks are available only in certain hosted tiers and CTFd Enterprise, not as a general self-hosted integration path ([CTFd webhooks docs](https://docs.ctfd.io/docs/integrations/webhooks/)).
- CTFd keeps its own user, challenge, solve and scoring models; a bridge means a second identity store and a second source of score truth.

## Decision (recommended, pending approval)

**Recommend Option A: custom Django engine.** Build challenges, submissions, scoring, first blood, leaderboard, tickets and administration in the ten Django applications described in [BACKEND_DESIGN.md](../architecture/BACKEND_DESIGN.md).

This is a **recommendation**, not an approved decision. D-01 is `Open` until the project owner confirms it.

## Rationale

1. **One authority.** The confirmed requirement says this platform's backend is the authoritative source of truth for scores, permissions, flags and eligibility. A CTFd integration either makes CTFd authoritative (violating the principle) or makes it a dependent component whose events must be mirrored (adding failure modes and reconciliation).
2. **The custom requirements are already the bulk of the product.** Event registration, quotas, verification, tickets, guest isolation, audit and the competition lifecycle are all in Django by requirement. Adding CTFd makes those interact with a second system for the challenge core.
3. **One transaction for scoring.** Solve + ledger + first blood + projection is one PostgreSQL transaction in Option A. With CTFd the solve is created elsewhere.
4. **Guest experience.** The spectator product requires strict exclusion of descriptions, hints, files and submission endpoints while still exposing metadata and activity. That is straightforward with role-selected serialisers in our own API and needs additional proxying around CTFd.
5. **Small team maintenance.** One codebase and one upgrade path; no plugin maintenance against an interface the vendor says can change.

The cost is that the competition core (flag matching, dynamic scoring, first blood, freeze, results) must be built and tested here. The design and test plan for that core already exist in this repository.

## Consequences

- Positive: single identity, single ledger, one deployable, full control of guest/admin UX, direct transactional correctness.
- Negative: more build effort on challenge/submission/scoring features; more tests required for the competition core (already listed in [SECURITY_TESTING.md](../security/SECURITY_TESTING.md)).
- Neutral: reference products remain useful for UX expectations; no code or assets are copied from them.

## Security implications

- One security perimeter: flags, ledger and permissions live in one backend with documented boundaries.
- No shared secrets or account-mapping bridge between two systems.
- The highest-risk paths (flag matching, first blood, quota reservation) are covered by the project's own tests and threat model.

## Alternatives rejected

- **Option B (CTFd integration):** rejected for the recommendation because of dual authority, identity duplication, guest restrictions and upgrade dependency. If the owner chooses B, the minimum integration contract is in [INTEGRATION_ARCHITECTURE.md](../architecture/INTEGRATION_ARCHITECTURE.md) §9 and must be designed and approved before any coding.
- **Option C (hybrid):** rejected for the highest complexity and weakest security story.

## Approval required

The project owner must confirm D-01 (Option A, B or C). If B or C is chosen, specify the CTFd version, hosting tier (webhooks are tier-limited), the identity bridge and who owns the authoritative score record.

---

## Related documents

- [Decision register](../planning/DECISION_REGISTER.md) — D-01
- [Integration architecture](../architecture/INTEGRATION_ARCHITECTURE.md)
- [Backend design](../architecture/BACKEND_DESIGN.md)
- [Technical references](../references/TECHNICAL_REFERENCES.md)
