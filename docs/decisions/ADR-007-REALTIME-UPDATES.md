# ADR-007 — Real-Time Update Strategy

| Field | Value |
|---|---|
| ADR number | 007 |
| Title | Real-time updates for leaderboard, solve activity and announcements |
| Status | **Accepted** — approved by the project owner as decision **D-08** on 2026-12-15 |
| Date | 2026-12-15 |
| Decision owner | Project owner |
| Related | [Leaderboard flow](../workflows/LEADERBOARD_FLOW.md), [Frontend design](../architecture/FRONTEND_DESIGN.md) §10, [Decision register](../planning/DECISION_REGISTER.md) D-08 |

---

## Context

Competitors and guests follow the competition live: leaderboard standings, solve activity, first-blood highlights and announcements. The platform runs a single event at a time for a small-to-moderate audience; the team is small; the backend is a Django monolith (WSGI or ASGI to be chosen at implementation). Correctness of data matters more than millisecond latency: a page reload must always show the same result from the server.

## Options considered

| Option | How it works | Advantages | Disadvantages |
|---|---|---|---|
| **A. Polling** | Client requests the existing JSON endpoint every N seconds through one hook | Simple; stateless; works with any proxy and server; easy to cache; no new server infrastructure; same authentication and authorisation path as the rest of the API | Update delay up to N seconds; repeated requests; load grows with viewers |
| **B. Server-Sent Events (SSE)** | One long-lived HTTP response per client; server pushes events | Near-instant updates; one-way only fits the display feed; works over HTTP | Holds a worker/async task per client; needs ASGI or careful worker sizing; proxy buffering/timeouts; reconnect handling; separate authorisation path for the stream |
| **C. WebSockets** | Bidirectional connection | Lowest latency; extensible | Needs ASGI + WebSocket server; separate auth and permission handling; reconnect/scale complexity; overkill for one-way display data |
| **D. Hybrid: polling now, SSE later if measured need** | Start with A; the client's `useLiveData` hook hides the transport so B can replace it without component changes | Low initial cost; data-driven decision; no component rework | Requires the transport abstraction; SSE work deferred |

## Decision

**Option A — API polling for the first release is ACCEPTED**, with the transport isolated behind one frontend hook and a transport-independent API response shape. Do not introduce WebSockets or require a real-time messaging infrastructure for the first event.

Initial implementation defaults:

- Competitor updates: approximately every **5 seconds**.
- Guest updates: approximately every **10 seconds**.
- Hidden or inactive browser tabs: approximately every **30 seconds** (and pause polling when the page is inactive).
- On failure, apply backoff before retrying.
- Cache appropriate responses; a short server-side cache (a few seconds) of the standings payload may be used if measured load requires it.
- On the competitor's own solve, refetch immediately instead of waiting for the next poll.
- Poll `GET /api/v1/leaderboard`, `/leaderboard/activity` and `/announcements` through one refresh hook.
- No authorisation decision is cached; every poll goes through the normal API permissions and role filtering.

These are initial implementation defaults, not immutable performance guarantees. Load testing may justify adjustments. Keep the API contracts independent of the polling implementation so Server-Sent Events can be considered later if measured requirements justify it.

## Rationale

1. **Fit for one-way display data.** The feed is server-to-client only; WebSockets' bidirectional ability is unused.
2. **Operational simplicity.** Polling needs no long-lived connections, no ASGI requirement, no channel layer, no additional infrastructure.
3. **Correctness unchanged.** Polling reads the same authorised, server-computed data.
4. **Cheap optimisation path.** A short server cache reduces load; SSE is a later drop-in inside the hook if measured polling load is too high.
5. **Proxy and network reality.** Venue networks and proxies may buffer or drop long-lived connections; short polls recover automatically.

## Consequences

- Positive: no new infrastructure; predictable behaviour; easy testing; same auth path; works behind ordinary proxies.
- Negative: updates lag by up to one interval; repeated requests when nothing changed; spectator traffic must be monitored (coarse rate limits at the proxy, optional cache).
- Neutral: `useLiveData` keeps the door open for SSE; live data is always advisory for display and reconciled on reload.

## Security implications

- Every poll applies the same authentication, permission and field filtering as a normal request; guests cannot receive private fields through the live path.
- If SSE is later added: the stream must authenticate the same way and apply the same role filtering; a push message must carry no data the role could not fetch directly; the stream must not bypass rate limits or leak existence of hidden challenges.
- A short cache never caches an authorisation decision or a secret value.
- No client-supplied values are accepted in polling parameters.

## Alternatives rejected

- **SSE first:** extra server model and proxy configuration for a latency gain the requirements do not demand.
- **WebSockets:** overengineered for one-way display data; not required for the first release.
- **Client-side optimistic leaderboard updates:** forbidden; the server owns scores and ranks.

---

## Related documents

- [Leaderboard flow](../workflows/LEADERBOARD_FLOW.md)
- [Leaderboard module](../modules/LEADERBOARD.md)
- [Frontend design](../architecture/FRONTEND_DESIGN.md) §10
- [Decision register](../planning/DECISION_REGISTER.md) D-08
