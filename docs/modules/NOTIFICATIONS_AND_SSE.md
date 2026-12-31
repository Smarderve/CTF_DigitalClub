# Notifications and SSE — KIUT Cyber CTF

Operational guide for the implemented notification flow. D-08 was originally accepted as polling only; the decision record was updated on 2026-12-31 after the notification polling load was measured and the SSE endpoint was expanded. See [ADR-007](../decisions/ADR-007-REALTIME-UPDATES.md).

## 1. Why the original polling approach was used

The first release kept the transport simple: one authenticated JSON endpoint, ordinary Django session/CSRF handling, no long-lived proxy connections and no extra infrastructure. The original D-08 defaults were about 5 seconds for competitors, 10 seconds for guests and 30 seconds for hidden tabs, with backoff.

## 2. Why it was changed

The frontend `NotificationProvider` used `POLL_INTERVAL_MS = 5000` and fetched `GET /api/v1/notifications/?limit=200` every 5 seconds while visible. Each poll downloaded up to 200 notification rows and unread state, even when nothing changed. `NotificationsPage` also called `refresh()` on every mount, adding a duplicate full-history request on navigation. Both `NotificationListView` and `NotificationCountView` called `services.process_scheduled_notifications()` on GET, so read requests wrote scheduled rows and delivered announcements.

## 3. Why SSE instead of WebSockets

Notifications are one-way server-to-browser events. Server-Sent Events fit that shape, reuse the existing HTTP/session/CSRF/proxy path, reconnect automatically through standard `Last-Event-ID`, and need no Django Channels or WebSocket server. WebSockets add bidirectional protocol handling that the product does not use.

## 4. Role of HTTP in the final architecture

HTTP remains authoritative for:

- Initial notification history (`GET /api/v1/notifications/`).
- Unread count (`GET /api/v1/notifications/count/`).
- One notification (`GET /api/v1/notifications/{id}/`).
- Mark one notification read (`POST /api/v1/notifications/{id}/read/`).
- Mark all read (`POST /api/v1/notifications/read-all/`).
- Read and update preferences (`GET/PATCH /api/v1/notifications/settings/`).
- Missed-event recovery when the stream reconnects or falls back.

The SSE stream is `GET /api/v1/notifications/stream/`. It is not a replacement for persistence or read-state actions.

## 5. Event format

SSE frames use `event:`, optional `id:` and JSON `data:`. Only `notification.created` has an SSE `id`, equal to the stable notification database id. `notification.read` and `notification.count_updated` deliberately omit `id:` so they cannot move the replay cursor backwards.

| Event | Data | Meaning |
|---|---|---|
| `connection.ready` | `{ "last_event_id": <int>, "heartbeat_seconds": <number>, "duration_seconds": <number> }` | Stream is authenticated and ready. |
| `notification.created` | `{ "notification": <notification payload>, "unread_count": <int> }` | A committed notification for the authenticated user. SSE id = notification id. |
| `notification.read` | `{ "notification_id": <int>, "notification": <payload>, "unread_count": <int> }` | One notification was marked read. |
| `notification.updated` | `{ "notification": <payload>, "unread_count": <int> }` | Reserved consistent event shape for updates. |
| `notification.count_updated` | `{ "unread_count": <int>, "updated": <int> }` | Unread count changed, for example mark-all. |
| `connection.error` | `{ "code": "SESSION_EXPIRED" or "SLOW_CONSUMER", "message": "..." }` | Stream is ending and the client must reconnect or sign in. |

Heartbeats are SSE comments (`: ping`), not notification events. Notification payloads use the existing API payload shape and do not expose session keys, passwords, flags or internal database fields.

## 6. Notification delivery lifecycle

1. Business transaction writes the `Notification` row (or shared `Announcement` plus recipient rows).
2. `transaction.on_commit()` schedules event publication. A rolled-back transaction publishes nothing.
3. After commit, the dispatcher checks whether the recipient has an open stream, loads the committed row with related announcement/event data, and publishes `notification.created` to that user only.
4. The event is queued to each authorized subscription for that user. Slow subscribers that overflow their bounded queue receive `connection.error` and reconnect to recover from the database.
5. The database stays authoritative. Offline users, dropped events and restarts are recovered by reconnecting with the last seen notification id or by HTTP reconciliation.

## 7. Authentication and authorization

- The stream uses Django's existing server-side session authentication and `SessionAccount` permission. Anonymous requests return `401`; inactive/suspended accounts are refused.
- The client never supplies a user id to select notifications. The server resolves `request.user` from the session.
- Each user only receives rows filtered by `user_id=request.user.pk`. Event/university/individual targeting is enforced when recipient rows are created by the existing announcement services.
- Every connection validates the `Origin` header when present against same-origin plus configured `CORS_ALLOWED_ORIGINS` and `CSRF_TRUSTED_ORIGINS`.
- While the stream is open, the server revalidates the session record, session expiry/idle timestamps and account status. Revoked sessions, expired sessions and suspended/inactive accounts receive `connection.error` with `SESSION_EXPIRED` and the connection ends.
- Production must use HTTPS so cookies are `Secure` and SSE travels over TLS.
- Per-user and global connection limits plus bounded queues protect workers from abandoned or slow connections.

## 8. Reconnection and missed-event recovery

The frontend keeps one `EventSource` per authenticated application session, independent of route changes. On an error it closes the browser's native retry loop and reconnects with exponential backoff (base 1 second, cap 30 seconds, jitter). The URL includes `last_event_id` equal to the highest notification id seen. The server replays newer notifications only for that user. Tab visibility changes trigger an immediate reconnect only when the stream is not connected.

When SSE is unavailable or keeps failing, the provider uses a controlled HTTP fallback: a `/notifications/count/` check every 30 seconds rising to 120 seconds with jitter, paused while hidden. It fetches full history only when the unread count differs. There is no repeated `/notifications/` poll to detect new rows.

The client also deduplicates by notification id across history, SSE events, reconnect replay, the legacy `live-announcement` event name and manual refresh.

## 9. Scheduled processing

HTTP notification GET views no longer call `process_scheduled_notifications()`. The idempotent service is run by:

```bash
cd backend
python manage.py process_scheduled_notifications
```

Run it every minute (or at least every few minutes) from cron, a systemd timer, Windows Task Scheduler or an external scheduler. It publishes due announcements, locks scheduled challenges, creates competition-ending notices and creates competition reminder notices. Existing row locks and dedupe keys prevent duplicate notifications across repeated or concurrent runs. Failures are logged through Django logging.

Render Free has no built-in cron and this repository does not add a paid scheduler service. Before a real event, configure an external scheduler or upgrade appropriately and run this command alongside `process_registration_expiry` and `run_retention`.

## 10. ASGI and deployment requirements

The Render start command is:

```text
uvicorn config.asgi:application --host 0.0.0.0 --port $PORT --workers 1 --proxy-headers --forwarded-allow-ips "*" --timeout-keep-alive 75 --timeout-graceful-shutdown 20
```

Requirements:

- Use the existing `config.asgi:application`; all HTTP routes, middleware, sessions, CSRF, admin MFA, static/media handling and REST APIs remain in the Django application.
- Run **one** Uvicorn worker for the current deployment. The SSE event hub is in-process; multiple workers or instances would need a shared broker before they can receive each other's live events.
- Use HTTPS at the edge. Render terminates TLS; Vercel rewrites `/api/*` to Render while keeping the browser on the Vercel HTTPS origin.
- Keep response headers `Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no` and `Vary: Cookie` on the stream. Proxy buffering must be disabled if the edge changes.
- Streams close after `NOTIFICATION_STREAM_DURATION_SECONDS` (default 300) and the client reconnects with its cursor; this bounds stuck connections and works with proxy timeouts.
- Uvicorn handles graceful shutdown; active streams end and clients reconnect. Bounded queues and connection limits prevent abandoned/slow clients accumulating.

The operator must update the Render service (or apply the Blueprint) from the old Gunicorn WSGI command to the Uvicorn ASGI command. This repository change does not deploy or alter production services automatically. Do not change `api-lakegroup`.

## 11. Redis decision

Redis is **not** introduced. The verified Render Blueprint defines one free web service with one worker, and no existing Redis service is configured. Adding Redis now would add a paid or unapproved dependency without a current multi-worker requirement. The event hub is isolated in `backend/apps/notifications/events.py` so a shared broker can replace it later if the deployment scales to multiple workers/instances. Without Redis, multiple workers would not share live fan-out; database replay on reconnect still recovers missed rows, but cross-worker real-time delivery would not be reliable. Do not raise Uvicorn worker count above 1 until a shared broker is added and tested.

## 12. Environment variables

See `backend/.env.example`. New optional settings:

| Variable | Default | Purpose |
|---|---|---|
| `NOTIFICATION_STREAM_DURATION_SECONDS` | `300` | Maximum stream lifetime before client reconnect. |
| `NOTIFICATION_STREAM_HEARTBEAT_SECONDS` | `15` | SSE heartbeat comment interval. |
| `NOTIFICATION_STREAM_SESSION_CHECK_SECONDS` | `15` | Session/account revalidation interval. |
| `NOTIFICATION_STREAM_MAX_CONNECTIONS_PER_USER` | `4` | Maximum concurrent streams per account. |
| `NOTIFICATION_STREAM_MAX_CONNECTIONS` | `500` | Maximum concurrent streams per worker. |
| `NOTIFICATION_STREAM_QUEUE_SIZE` | `128` | Bounded per-connection event queue. |

No Redis URL, password or new secret is required.

## 13. Local development

Standard local setup remains the same. For an ASGI-like stream check, run:

```bash
cd backend
DJANGO_SETTINGS_MODULE=config.settings.development uvicorn config.asgi:application --host 127.0.0.1 --port 8000
```

Run scheduled processing in another terminal or with cron:

```bash
cd backend
python manage.py process_scheduled_notifications
```

The Vite dev proxy forwards `/api` including the SSE response. Use a normal browser login; `EventSource` sends the session cookie with credentials. Test with multiple accounts/tabs to verify per-user isolation and reconnect behavior.

## 14. Production deployment requirements

1. Apply the updated Render Blueprint/start command (single Uvicorn worker).
2. Keep `DJANGO_SECURE_COOKIES=true`, `DJANGO_SECURE_SSL_REDIRECT=true`, HTTPS frontend/backend origins and CSRF trusted origins configured.
3. Ensure the edge/proxy does not buffer `text/event-stream`; keep timeouts above the stream heartbeat and below/around the stream duration reconnect cycle.
4. Configure an external scheduler for `process_scheduled_notifications` (and existing scheduled retention/expiry commands).
5. Verify with two authenticated accounts that each receives only its own notifications, logout ends delivery, reconnect recovers missed rows, and no repeated `/api/v1/notifications/` requests appear in the browser network panel.

Production behavior has **not** been verified against the live Render/Vercel deployment in this repository change.

## 15. Local verification measurements (2026-12-31)

These are local measurements from the repository test environment, not production benchmarks:

- Frontend suite: 33 files, 159 tests passed, including the realtime notification tests that assert one stream per session, zero repeated history polling, no refetch on navigation, reconnect with `Last-Event-ID`, and controlled fallback. `npm run typecheck` and `npm run build` passed.
- Backend notification tests: 14 tests passed. The full backend suite ran 196 tests with 15 failures and 9 errors in unrelated certificate/progression/submission flows that require starting a challenge timer; the same failure was reproduced on unmodified `HEAD`, and no submission/challenge files were changed by this work.
- Database queries: creating a notification with one active SSE subscriber executed 3 SQL queries in the local SQLite test environment.
- In-process hub fan-out benchmark with simultaneous consumer threads: 10/50/100 subscribers each receiving 100 events (1,000/5,000/10,000 events) completed in 38/145/118 ms total wall time, with average delivery latency 10/17/30 ms, p95 24/37/57 ms, peak traced Python memory 165/597/1,819 KB, and publisher CPU time 31/141/109 ms. Thread scheduling and Python GIL overhead are included; this does not model HTTP/ASGI network delivery or Render resource limits.
- Production ASGI/SSE, proxy streaming, backend restarts, and multi-worker behavior were not tested against deployed Render/Vercel infrastructure.

## 16. Known limitations

- In-process event hub supports one ASGI worker. Multi-worker/multi-instance fan-out requires a shared broker (for example Redis pub/sub) and has not been added.
- Replay returns at most 200 missed notifications per reconnect, starting after the supplied cursor; if more are missed, the next reconnect continues from the new cursor. HTTP history remains available for full history.
- The stream closes every `NOTIFICATION_STREAM_DURATION_SECONDS` by design and relies on client reconnection; brief gaps are recovered from the database.
- SSE through Vercel rewrites depends on proxy streaming behavior and timeouts; not tested against production in this change.
- Render Free sleeps after inactivity; a sleeping backend cannot deliver SSE events until wake-up. The database remains authoritative and clients reconcile on reconnect.
- Run `process_scheduled_notifications` from an external scheduler; no paid scheduler service was added.
