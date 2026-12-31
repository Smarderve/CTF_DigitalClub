# ADR-007 — Real-Time Update Strategy

| Field | Value |
|---|---|
| ADR number | 007 |
| Title | Real-time updates for notifications, leaderboard, solve activity and announcements |
| Status | **Accepted — updated 2026-12-31** (original polling-only decision preserved below; notification delivery now uses authenticated SSE) |
| Original date | 2026-12-15 |
| Updated | 2026-12-31 |
| Decision owner | Project owner (original D-08); implementation amendment documented for review |
| Related | [Notifications and SSE guide](../modules/NOTIFICATIONS_AND_SSE.md), [Leaderboard flow](../workflows/LEADERBOARD_FLOW.md), [Frontend design](../architecture/FRONTEND_DESIGN.md) §10, [Decision register](../planning/DECISION_REGISTER.md) D-08 |

---

## 1. Original context and decision (2026-12-15)

Competitors and guests follow the competition live: leaderboard standings, solve activity, first-blood highlights and announcements. The platform runs a single event at a time for a small-to-moderate audience; the team is small; the backend is a Django monolith. Correctness of data matters more than millisecond latency.

The original options considered were:

| Option | Trade-off |
|---|---|
| **A. Polling** | Simple, stateless, works through any proxy, same auth path, but repeated requests and update lag. |
| **B. Server-Sent Events (SSE)** | Near-instant one-way push over HTTP, but needs ASGI/proxy handling, reconnect and stream authorization. |
| **C. WebSockets** | Bidirectional, lowest latency, but unnecessary protocol, auth and scaling complexity for one-way data. |
| **D. Hybrid: polling now, SSE later if measured need** | Low initial cost, transport isolation, defer SSE until justified. |

**Original decision (D-08, accepted 2026-12-15): Option A/D first phase — API polling for the first release.** Defaults were about 5 seconds for competitor updates, 10 seconds for guest updates, 30 seconds for hidden tabs, with backoff, short optional caches and transport-independent API contracts. WebSockets were not required. The original rationale: operational simplicity, correctness through normal authorized reads, cheap later optimization path and proxy resilience.

The original consequences were documented as: updates lag by up to one interval, repeated requests continue when nothing changed, and spectator traffic needs monitoring. SSE was explicitly left as a future consideration only if measured load justified it.

## 2. Why the decision was updated

The implemented notification provider used `POLL_INTERVAL_MS = 5000` and requested `GET /api/v1/notifications/?limit=200` every 5 seconds while the tab was visible. That repeated full-history read even when no new notification existed. `NotificationsPage` also fetched the same history on every mount/navigation. Both notification GET views additionally ran `process_scheduled_notifications()`, so read traffic performed scheduled writes and announcement delivery. These were real measured/observed behaviors in the code and local tests, not a theoretical concern.

## 3. Updated decision (2026-12-31)

**Use authenticated Server-Sent Events for private notification delivery, keep HTTP for history/actions/recovery, and run scheduled processing outside GET requests.**

- The existing `/api/v1/notifications/stream/` endpoint is upgraded to deliver all private notification categories using stable event IDs and `Last-Event-ID` replay.
- The frontend keeps one `EventSource` subscription per authenticated application session in the existing `NotificationProvider`; no component opens a second stream.
- Periodic `/api/v1/notifications/` polling is removed. When SSE is unavailable, controlled `/notifications/count/` fallback checks run with exponential backoff and pause while hidden; full history is fetched only when the count changes.
- Scheduled notifications are processed by `python manage.py process_scheduled_notifications` from an external scheduler, never by notification GET views.
- Render starts `config.asgi:application` with Uvicorn and one worker. The single-worker deployment uses a per-user in-process event hub with transaction-safe after-commit dispatch.
- Redis is not introduced. The current Render architecture has one web service/worker and no Redis service; adding a paid or unapproved dependency is not justified. A shared broker remains a prerequisite before running multiple workers/instances.

## 4. Why SSE over WebSockets

SSE is one-way server-to-client, which matches notifications. It uses ordinary HTTP, existing session cookies and CSRF/authorization boundaries, standard reconnect semantics and optional `Last-Event-ID`. WebSockets would add bidirectional protocol handling, a separate auth path and Django Channels/WebSocket infrastructure without a product requirement. The existing SSE endpoint was upgraded instead of creating a parallel transport.

## 5. HTTP role in the final architecture

HTTP remains responsible for initial history, unread count, detail, mark-one/mark-all read, preference read/update and recovery/fallback reconciliation. SSE delivers new/updated events and explicit read/count synchronization; it never replaces database persistence or read-state endpoints.

## 6. Notification delivery lifecycle

1. Create the notification row inside the business transaction (shared announcement content plus recipient rows, or a personal notification).
2. Register publication with `transaction.on_commit()`.
3. After a successful commit, dispatch to the recipient's active subscriptions only; rollback publishes nothing.
4. Deliver `notification.created` through authorized per-user subscriptions.
5. Keep the database authoritative: reconnect replay or HTTP reconciliation recovers events missed while disconnected.

Slow subscriptions have bounded queues; overflow closes the stream with `connection.error` so the client reconnects and replays from the database.

## 7. Auth, security and connection lifecycle

- Django server-side session authentication and `SessionAccount` permission protect the stream; anonymous requests get `401`.
- The server resolves the user from the session and never trusts a client-supplied user id. Each query filters by that user id, preserving event/university/individual targeting and role boundaries.
- Origin validation accepts same-origin and configured trusted frontend origins only.
- Open streams revalidate session existence, expiry/idle timestamps and account active/suspended state; revoked sessions and suspended accounts are terminated.
- Queue/connection limits, heartbeats, max stream duration, graceful shutdown and client reconnection handle abandoned/slow clients.
- Production requires HTTPS. No session token or secret is placed in query parameters.

## 8. Reconnection and recovery

The client deduplicates by notification id and reconnects with exponential backoff and jitter (1 second base, 30 seconds cap). It sends the highest seen notification id as `last_event_id`; the server replays newer rows for that user only. `notification.created` carries the only SSE id, and non-created events omit `id:` so read/count events cannot move the cursor backwards. When SSE is unavailable, controlled HTTP count checks (30→120 seconds with jitter, paused hidden) trigger full history recovery only when the count differs.

## 9. ASGI deployment and Redis decision

Render starts `uvicorn config.asgi:application --host 0.0.0.0 --port $PORT --workers 1 --proxy-headers --forwarded-allow-ips "*" --timeout-keep-alive 75 --timeout-graceful-shutdown 20`. All existing routes, middleware, session auth, CSRF, admin MFA and static/media behavior remain in Django. One worker is required because event distribution is process-local; multi-worker/multi-instance delivery would need a shared Redis pub/sub or equivalent broker. Redis is documented as a future scaling dependency only, not added now.

## 10. Operational limitations

- Single Uvicorn worker only for reliable in-process fan-out.
- Replay returns at most 200 missed notifications per reconnect after the cursor, oldest first; additional missed rows are recovered on the next reconnect. Full history remains on HTTP.
- Stream duration defaults to 300 seconds before intentional reconnect; proxy timeout/buffering must be compatible.
- Render Free sleeps after inactivity; SSE cannot deliver while asleep, and reconnecting clients recover persisted notifications.
- Live production SSE through Render/Vercel has not been verified by this change; local tests and configuration only.
- An external scheduler is required for `process_scheduled_notifications`; no paid scheduler was added.

## 11. Environment and operation

Optional stream settings: `NOTIFICATION_STREAM_DURATION_SECONDS` (300), `NOTIFICATION_STREAM_HEARTBEAT_SECONDS` (15), `NOTIFICATION_STREAM_SESSION_CHECK_SECONDS` (15), `NOTIFICATION_STREAM_MAX_CONNECTIONS_PER_USER` (4), `NOTIFICATION_STREAM_MAX_CONNECTIONS` (500), `NOTIFICATION_STREAM_QUEUE_SIZE` (128). See [Notifications and SSE](../modules/NOTIFICATIONS_AND_SSE.md) and [Render deployment](../DEPLOYMENT_RENDER.md).

## 12. Related documents

- [Notifications and SSE guide](../modules/NOTIFICATIONS_AND_SSE.md)
- [Leaderboard flow](../workflows/LEADERBOARD_FLOW.md)
- [Frontend design](../architecture/FRONTEND_DESIGN.md) §10
- [Decision register](../planning/DECISION_REGISTER.md) D-08
- [Render deployment](../DEPLOYMENT_RENDER.md)
