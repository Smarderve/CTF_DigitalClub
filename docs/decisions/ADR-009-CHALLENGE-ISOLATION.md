# ADR-009 — Challenge Isolation Integration

| Field | Value |
|---|---|
| ADR number | 009 |
| Title | Live challenge deployment and isolation integration |
| Status | **Pending approval** — integration point only; decision ID **D-09**. No live infrastructure is designed or built here. |
| Date | 2026-12-15 |
| Decision owner | Project owner |
| Related | [Integration architecture](../architecture/INTEGRATION_ARCHITECTURE.md) §8, [Challenge engine](../modules/CHALLENGE_ENGINE.md) §9.2, [Security boundaries](../security/SECURITY_BOUNDARIES.md) B8–B9 |

---

## Context

The platform must support two challenge delivery models: static (downloadable files) and live (interactive targets such as vulnerable web applications or remote services). Live targets are hostile by definition: they are intentionally exploitable. If a target can reach the platform's API, database, session store, private files or another competitor's instance, a challenge becomes a breach of the competition and of participant data.

The project brief says to document live infrastructure and isolation as a **future integration point** where implementation details remain undecided, and not to design a full hosting or deployment system. D-09 is open.

## Options considered

| Option | Description | Risks / notes |
|---|---|---|
| **A. Shared target per challenge** | One running instance of a challenge for all competitors | Simplest; one competitor's attack can affect others (denial of service, defacement, flag left behind); acceptable only for stateless, restartable challenges with per-instance-independent flags; still requires isolation from the platform |
| **B. Per-competitor instance** | Each competitor gets their own container/VM or namespace | Strongest fairness and isolation between competitors; needs provisioning, lifecycle, quotas and cleanup; more infrastructure |
| **C. Per-team instance** | Not applicable: no teams in this project | — |
| **D. External hosted targets provided by third parties** | Challenge links to an external service | Data/availability dependency; access control only through the external service; not suitable for platform-controlled flags |

For all options, the network isolation boundary is the same and is the non-negotiable part.

## Decision (recommended minimum boundary, pending approval)

No provisioning technology is chosen. This ADR records the **security boundary and application-side contract** that any approved live integration must satisfy:

1. **Separate network zone.** Live targets run on separate hosts in a network segment with no route to the platform API, PostgreSQL, session store, private file storage or the internal network. The platform does not share a host or network namespace with a live target.
2. **Isolation between competitors.** Where a challenge could be affected by another competitor (stateful services, shared credentials, shared flags), instances are isolated per competitor or the target is designed to be safely shared and restartable. The decision per challenge is recorded with the challenge.
3. **No platform secrets in the target.** No database credentials, `SECRET_KEY`, session secrets, signing keys or API tokens are placed in a challenge environment. Where a target needs a per-instance flag, the platform generates it, stores its copy platform-side and injects only that target's flag.
4. **Narrow provisioning interface (if automated).** A dedicated provisioner (inside the backend or beside it) exposes only create/status/extend/destroy for a challenge instance, authenticated with a dedicated credential. It has no general database or filesystem access. Every lifecycle action is recorded and audited.
5. **Access authorisation on the platform.** Connection information is returned only to an eligible competitor while the challenge is open. The platform does not proxy raw target traffic through its API origin; the competitor's browser connects directly to the target address, which must be a separate hostname so platform cookies are not sent to it.
6. **Lifecycle and limits.** Instances have a creation time, expiry and resource caps (CPU, memory, disk, lifetime) configured outside the target. Destroyed instances invalidate their per-instance flag.
7. **Flag validation stays on the platform.** A target's self-reported solve is never trusted; the competitor submits the flag through the normal submission pipeline and the platform validates it.

## Rationale

- The highest risk (T43/T44) is lateral movement from a deliberately vulnerable target into competition data. Network separation and absence of platform secrets are the controls that actually prevent it; the provisioning tool is secondary.
- Designing the boundary now lets the challenge model store a delivery type and connection metadata without committing to a container platform, VM provider or orchestration system.
- Keeping flag validation and eligibility on the platform preserves the "backend is authoritative" principle regardless of how targets are hosted.

## Consequences

- Positive: a clear checklist for any future live integration; no accidental sharing of network or credentials; the rest of the platform needs only "challenge open + connection info".
- Negative: live challenges need separate infrastructure and operational effort; the first event may be static-only until D-09 is confirmed.
- Neutral: per-challenge choice between shared and per-competitor instances is stored as configuration.

## Security implications

- A live target must not be reachable from the platform network and must not reach the platform network (both directions).
- A compromised target must not yield platform credentials, session tokens, database access, other competitors' flags or the ability to alter scores.
- The platform must not be used as an SSRF proxy for target traffic (no general fetch of user-supplied URLs).
- LC tests in [SECURITY_TESTING.md](../security/SECURITY_TESTING.md) apply only after live targets exist; until then the risk is theoretical and documented.

## Alternatives rejected

- **Running live targets on the application host or the same database network:** rejected outright; fails the core isolation requirement.
- **Selecting a provisioning technology now:** rejected; D-09 is open and the brief asks not to design a hosting system.
- **Letting a target report solves directly to the platform:** rejected; breaks flag authority and eligibility checks.

## Approval required

The project owner must confirm D-09:

1. Whether live challenges are in scope for the first event.
2. Which live challenge types (web app, remote service, other).
3. Shared target versus per-competitor instance per challenge type.
4. Where targets run, how they are isolated from the platform and from each other, and who operates them.
5. Resource limits, lifetime and provisioning approach.

Until D-09 is confirmed, only `STATIC` challenges are implemented and no live infrastructure is deployed.

---

## Related documents

- [Integration architecture](../architecture/INTEGRATION_ARCHITECTURE.md) §8
- [Challenge engine](../modules/CHALLENGE_ENGINE.md) §9.2
- [Security boundaries](../security/SECURITY_BOUNDARIES.md) B8–B9
- [Threat model](../security/THREAT_MODEL.md) T43, T44
- [Decision register](../planning/DECISION_REGISTER.md) D-09
