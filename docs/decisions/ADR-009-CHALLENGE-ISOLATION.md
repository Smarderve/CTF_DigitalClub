# ADR-009 — Challenge Isolation Integration

| Field | Value |
|---|---|
| ADR number | 009 |
| Title | Live challenge deployment and isolation integration |
| Status | **Accepted** — approved by the project owner as decision **D-09** on 2026-12-15. Scope decision: static challenges only for the first event; future live boundary recorded below. No live infrastructure is designed or built. |
| Date | 2026-12-15 |
| Decision owner | Project owner |
| Related | [Integration architecture](../architecture/INTEGRATION_ARCHITECTURE.md) §8, [Challenge engine](../modules/CHALLENGE_ENGINE.md) §9.2, [Security boundaries](../security/SECURITY_BOUNDARIES.md) B8–B9 |

---

## Context

The platform keeps two challenge delivery models in its domain model: static (downloadable files) and live (interactive targets such as vulnerable web applications or remote services). Live targets are hostile by definition: they are intentionally exploitable. If a target can reach the platform's API, database, session store, private files or another competitor's instance, a challenge becomes a breach of the competition and of participant data.

The project brief asks to document live infrastructure and isolation as a future integration point and not to design a full hosting or deployment system. D-09 decided the first-release scope and the boundary for future live challenges.

## Options considered

| Option | Description | Risks / notes |
|---|---|---|
| **A. Static only for the first event; live boundary documented for later** | No live targets deployed; static challenges only | Safest and simplest for a first event |
| **B. Shared target per challenge** | One running instance for all competitors | One competitor's attack can affect others; requires isolation from the platform |
| **C. Per-competitor instance** | Each competitor gets their own container/VM/namespace | Strongest fairness and isolation; needs provisioning, lifecycle, quotas and cleanup |
| **D. Per-team instance** | Not applicable: no teams in this project | — |
| **E. External hosted targets provided by third parties** | Challenge links to an external service | Data/availability dependency; access control only through the external service |

For any future live option, the network isolation boundary is the same and is non-negotiable.

## Decision

**D-09 is ACCEPTED: the first release supports static challenge resources and downloadable attachments only.** Do not deploy vulnerable challenge applications, live targets or challenge infrastructure as part of the first release. Keep the architecture extensible for future interactive challenges: the challenge model stores a delivery type and validated connection/link-out metadata, but the `LIVE` delivery type is not enabled in the first release.

Future live challenge infrastructure must have:

1. **Separate hosts or appropriately isolated infrastructure.** Live targets run on separate hosts in a network segment with no route to the platform API, PostgreSQL, session store, private file storage or internal services. The platform does not share a host or network namespace with a live target. No access to the main application database; no access to internal services; no shared credentials with the main application; network restrictions in both directions.
2. **Isolation between targets.** Where a challenge could be affected by another competitor (stateful services, shared credentials, shared flags), instances are isolated per competitor or the target is designed to be safely shared and restartable. The decision per challenge is recorded with the challenge.
3. **No platform secrets in the target.** No database credentials, `SECRET_KEY`, session secrets, signing keys or API tokens are placed in a challenge environment. Where a target needs a per-instance flag, the platform generates it, stores its copy platform-side and injects only that target's flag.
4. **Narrow provisioning interface (if automated).** A dedicated provisioner exposes only create/status/extend/destroy for a challenge instance, authenticated with a dedicated credential, with no general database or filesystem access. Every lifecycle action is recorded and audited.
5. **Access authorisation on the platform.** Connection information is returned only to an eligible competitor while the challenge is open. The platform does not proxy raw target traffic through its API origin; target addresses use a separate hostname so platform cookies are not sent to it. Target URLs and link-out information are validated.
6. **Resource and lifetime limits.** Instances have a creation time, expiry and resource caps (CPU, memory, disk, lifetime) configured outside the target. Destroyed instances invalidate their per-instance flag.
7. **Flag validation stays on the platform.** A target's self-reported solve is never trusted; the competitor submits the flag through the normal submission pipeline.
8. **Separate threat model and security review.** A live challenge deployment requires its own threat model and security review before it is introduced.

## Rationale

- The highest risk (T43/T44) is lateral movement from a deliberately vulnerable target into competition data. Network separation and absence of platform secrets prevent it.
- Keeping flag validation and eligibility on the platform preserves the "backend is authoritative" principle regardless of how targets are hosted.
- Deferring live targets removes a large infrastructure and security risk from the first event.

## Consequences

- Positive: a clear checklist for any future live integration; no accidental sharing of network or credentials; the first release has no target infrastructure.
- Negative: no interactive challenges in the first event; live challenges will need separate infrastructure, a provisioning design and a new security review.
- Neutral: the challenge model carries the delivery-type field; the `LIVE` path is disabled.

## Security implications

- A live target must not be reachable from the platform network and must not reach the platform network (both directions).
- A compromised target must not yield platform credentials, session tokens, database access, other competitors' flags or the ability to alter scores.
- The platform must not be used as an SSRF proxy for target traffic.
- LC tests in [SECURITY_TESTING.md](../security/SECURITY_TESTING.md) apply only after live targets exist.

## Alternatives rejected

- **Live targets in the first event:** rejected by D-09; static challenges only.
- **Running live targets on the application host or the same database network:** rejected outright; fails the core isolation requirement.
- **Letting a target report solves directly to the platform:** rejected; breaks flag authority and eligibility checks.

---

## Related documents

- [Integration architecture](../architecture/INTEGRATION_ARCHITECTURE.md) §8
- [Challenge engine](../modules/CHALLENGE_ENGINE.md) §9.2
- [Security boundaries](../security/SECURITY_BOUNDARIES.md) B8–B9
- [Threat model](../security/THREAT_MODEL.md) T43, T44
- [Decision register](../planning/DECISION_REGISTER.md) D-09
