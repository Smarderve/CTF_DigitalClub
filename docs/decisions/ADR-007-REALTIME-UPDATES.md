# ADR-007 — Real-Time Update Strategy

| Field | Value |
|---|---|
| ADR number | 007 |
| Title | Real-time updates for leaderboard, solve activity and announcements |
| Status | **Pending approval** — recommendation only; decision ID **D-08** |
| Date | 2026-12-15 |
| Decision owner | Project owner |
| Related | [Leaderboard flow](../workflows/LEADERBOARD_FLOW.md), [Frontend design](../architecture/FRONTEND_DESIGN.md) §10, [Decision register](../planning/DECISION_REGISTER.md) D-08 |

---

## Context

Competitors and guests follow the competition live: leaderboard standings, solve activity, first-blood highlights and announcements. The transport is undecided (D-08). The platform runs a single event at a time for a small-to-moderate audience; the team is small; the backend is a Django monolith (WSGI or ASGI to be chosen at implementation). Correctness of data matters more than millisecond latency: a page reload must always show the same result from the server.

## Options considered

| Option | How it works | Advantages | Disadvantages |
|---|---|---|---|
| **A. Polling** | Client requests the existing JSON endpoint every N seconds through one hook | Simple; stateless; works with any proxy and server; easy to cache; no new server infrastructure; same authentication and authorisation path as the rest of the API | Update delay up to N seconds; requests keep coming even when nothing changes; load grows with viewers |
| **B. Server-Sent Events (SSE)** | One long-lived HTTP response per client; server pushes events | Near-instant updates; one-way only fits the leaderboard/activity feed; simpler than WebSockets; works over HTTP | Holds a server worker/async task per connected client; needs an ASGI/async setup or careful worker sizing; proxy buffering/timeouts must be configured; reconnect handling on the client; a separate authorisation path for the stream |
| **C. WebSockets** | Bidirectional connection | Lowest latency; extensible | Needs ASGI + WebSocket server; separate auth and permission handling; reconnect/scale complexity; overkill for one-way display data; more to secure |
| **D. Hybrid: polling during `ACTIVE`, SSE later if measured need** | Start with A; the client's `useLiveData` hook hides the transport, so B can replace it without component changes | Low initial cost; data-driven decision; no rework of components | Requires discipline to keep the transport abstraction; SSE work deferred |

## Decision (recommended, pending approval)

**Recommend Option A (polling) for the first implementation, with the transport isolated behind one frontend hook and one API response shape.**

Specific recommended settings:

- Poll `GET /api/v1/leaderboard`, `/leaderboard/activity` and `/announcements` with one refresh hook.
- Interval: 5–15 seconds while the event is `ACTIVE` or `FROZEN` (shorter for the live leaderboard, longer for activity); slower or disabled before and after the event; pause when the browser tab is hidden.
- On the competitor's own scoring action (own solve), refetch immediately instead of waiting for the next poll.
- Pagination and `ETag`/cache-friendly responses where practical; an optional short server-side cache (a few seconds) of the standings payload if measured load requires it.
- No authorisation decision is cached; every poll goes through the normal API permissions and role filtering.
- The API response shape is transport-independent so that SSE can be added later without changing components.

**Not immediately:** SSE or WebSockets. Revisit after measuring real load at an event. WebSockets are not recommended for this product unless a bidirectional feature is later approved.

This is a **recommendation**, not an approved decision.

## Rationale

1. **Fit for one-way display data.** The feed is server-to-client only; WebSockets' bidirectional ability is unused.
2. **Operational simplicity.** Polling needs no long-lived connections, no ASGI requirement, no channel layer, no additional infrastructure. The small team can operate it during an event.
3. **Correctness unchanged.** Polling reads the same authorised, server-computed data; correctness does not depend on push.
4. **Cheap optimisation path.** A short server cache reduces load; SSE is a later drop-in improvement inside the hook if polling load is measured too high.
5. **Proxy and network reality.** Venue networks and proxies may buffer or drop long-lived connections; short polls recover automatically.

## Consequences

- Positive: no new infrastructure; predictable behaviour; easy testing; same auth path; works behind ordinary proxies.
- Negative: updates lag by up to one interval; repeated requests when nothing changed; spectator traffic must be monitored (coarse rate limits at the proxy, optional cache).
- Neutral: `useLiveData` keeps the door open for SSE; live data is always advisory for display and reconciled on reload.

## Security implications

- Every poll applies the same authentication, permission and field filtering as a normal request; guests cannot receive private fields through the live path.
- If SSE is later added: the stream must authenticate the same way and apply the same role filtering; a push message must carry no data the role could not fetch directly; the stream must not bypass rate limits or leak existence of hidden challenges.
- A short cache never caches an authorisation decision or a secret value.
- No client-supplied values are accepted in polling parameters (no ordering, no score filters).

## Alternatives rejected (for the initial implementation)

- **SSE first:** extra server model and proxy configuration for a latency gain the requirements do not demand.
- **WebSockets:** overengineered for one-way display data; adds authentication and scaling complexity.
- **Client-side optimistic leaderboard updates:** forbidden; the server owns scores and ranks.

## Approval required

The project owner must confirm D-08:

1. Transport: polling (recommended), SSE, or WebSocket.
2. Acceptable update delay (for example 5–15 seconds).
3. Expected concurrent viewer count, so intervals and any server cache can be sized.

---

## Related documents

- [Leaderboard flow](../workflows/LEADERBOARD_FLOW.md)
- [Leaderboard module](../modules/LEADERBOARD.md)
- [Frontend design](../architecture/FRONTEND_DESIGN.md) §10
- [Decision register](../planning/DECISION_REGISTER.md) D-08
