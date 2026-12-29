# Lab and machine-environment prerequisites

Status: draft, not implemented. This document lists the kinds of evidence a later Phase 2
or similar effort should produce before any hosted challenge environment is treated as usable.

It is a planning placeholder. It is not a build spec. It does not describe a live system.

## Purpose

A hosted challenge environment may be a machine, container, network target, or another
controlled resource outside the competition database. If such environments exist, the
competition must be able to create them, restrict them, use them safely, and remove or
reset them when the competition no longer needs them.

This document starts that list of requirements so the work is not reopened from scratch later.

## Capability checklist

### Provisioning

- Challenge environments can be created from a defined source, not ad hoc.
- Creation is reproducible enough to explain what changed between one environment and another.
- A failed creation is clearly reported and does not leave the system assuming the environment
  exists.
- Environment identity or address is recorded for later operation and audit.

### Isolation

- A participant cannot reach another participant's environment through the intended access path.
- A participant cannot reach another challenge's environment through the intended access path.
- There is an explicit boundary between competition infrastructure and the hosted environment.
- Credentials, network paths, and shared services are treated as sensitive and are not reused
  lightly.

### Access control

- Access is granted to a specific participant for a specific challenge, not broadly.
- Access is time-limited and tied to the competition's attempt or session rules where relevant.
- Access can be revoked if the participant's registration, approval, or event eligibility
  changes.
- Access is auditable.

### Lifecycle

- An environment has a defined starting state for each attempt where that matters.
- An environment can be reset or retired without depending on manual cleanup that the platform
  cannot verify.
- An environment can be retired at the end of its useful life, and retirement is recorded.
- Shared or licensed tooling is handled explicitly, not assumed to be available everywhere.

### Verification

- There is a verification step that confirms the environment is reachable and usable before a
  participant is directed to it.
- There is a verification step that confirms the environment is removed or reset after teardown.
- Verification failures are treated as a real problem, not silently ignored.

### Operational safety

- The platform does not assume every environment will always be available or healthy.
- There is a defined reaction when an environment cannot be prepared, cannot be reached, or
  behaves unexpectedly.
- The platform does not expose internal infrastructure details to participants unless that is
  explicitly part of the challenge.

## Decisions to record later

These are not answers yet. They are the kinds of decisions the future phase should settle and
write down:

- What kinds of environments are in scope.
- Whether environments are per-challenge, per-participant, or shared in a controlled way.
- How creation, reset, and removal are triggered.
- What counts as a successful provisioning or teardown.
- How failures are handled and reported.
- What audit or logging the hosted environment produces.
- How sensitive tooling or licensing is handled.

## Current status

Nothing here is implemented. The folder `docs/labs/` exists so future working notes can be
kept in one place, but no environment provisioning or teardown has been built or verified.
