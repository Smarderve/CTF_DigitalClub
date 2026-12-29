# Lab / machine environment provisioning

Status: not implemented. Planned for a future phase.

Machine-side work for the KIUT Cyber Competition is intentionally deferred. The existing
architecture and product notes describe the intent, but the provisioning, lifecycle,
isolation, and verification details for challenge machines are not wired in yet. This
folder should become the working reference for that phase.

## What this phase should cover

- Creating and tearing down challenge environments without faking them.
- Isolation between participants and between challenges.
- Managed starting conditions, state capture, and controlled reset behavior.
- Verification that a machine is usable and behaves as expected before participants rely
  on it.
- Handling shared or licensed tooling where the competition cannot copy or emulate it.

## Open questions to record

These are the kinds of decisions this docs folder should eventually hold answers for:

- What count of environments is expected, and how that scales.
- Whether environments are static templates or per-challenge builds.
- How participant access is granted and revoked.
- How machine state is reset between attempts and between events.
- How the backend can confirm a machine is provisioned and reachable when needed.
- What happens when an environment cannot be prepared in time.

## How to use this folder now

Do not treat this folder as a usable guide yet. It is a placeholder for Phase 2 planning
and the decisions that must be made before any lab behavior is built or documented in detail.
