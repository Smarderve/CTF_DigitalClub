import asyncio
import time

from asgiref.sync import sync_to_async
from django.conf import settings
from django.http import StreamingHttpResponse
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.notifications import events as stream_events
from apps.notifications import services
from apps.notifications.sessions import origin_is_allowed, session_is_valid_for_stream
from common.exceptions import ApiError
from common.permissions import SessionAccount, SecureAPIView


class NotificationListView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        queryset = services.notifications_for_user(
            request.user,
            filter_name=request.query_params.get("filter"),
            category=request.query_params.get("category"),
        )
        try:
            limit = min(max(int(request.query_params.get("limit", 100)), 1), 200)
        except (TypeError, ValueError):
            limit = 100
        results = [services.notification_payload(item) for item in queryset[:limit]]
        return Response(
            {
                "results": results,
                "count": queryset.count(),
                "unread_count": services.unread_count_for_user(request.user),
            }
        )


class NotificationDetailView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request, pk: int):
        notification = (
            services.base_queryset_for_user(request.user).filter(pk=pk).first()
        )
        if notification is None:
            raise ApiError("NOT_FOUND", "Notification not found.", 404)
        return Response(services.notification_payload(notification))


class NotificationCountView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        return Response({"unread_count": services.unread_count_for_user(request.user)})


class NotificationReadView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def post(self, request, pk: int):
        notification = services.mark_notification_read(user=request.user, notification_id=pk)
        return Response(
            {
                **services.notification_payload(notification),
                "unread_count": services.unread_count_for_user(request.user),
            }
        )


class NotificationReadAllView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def post(self, request):
        updated = services.mark_all_read(user=request.user)
        return Response({"updated": updated, "unread_count": services.unread_count_for_user(request.user)})


def _replay_notification_payloads(user_id: int, after_id: int, limit: int = 200):
    rows = list(
        services.base_queryset_for_user_id(user_id)
        .filter(pk__gt=after_id)
        .order_by("pk")[:limit]
    )
    unread_count = services.unread_count_for_user_id(user_id)
    return [services.notification_payload(row) for row in rows], unread_count


class NotificationStreamView(SecureAPIView):
    """Authenticated Server-Sent Events stream for all private notifications.

    The connection resolves the user from the Django session only. Event IDs
    are stable notification IDs and advance monotonically; non-created events
    have no SSE id so they cannot move the replay cursor backwards. On
    reconnect the server replays notifications newer than ``Last-Event-ID`` or
    ``last_event_id``. Without a cursor, the stream starts at the latest row.
    """

    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        if not origin_is_allowed(request):
            raise ApiError("ORIGIN_NOT_ALLOWED", "Origin is not allowed for notification stream.", 403)

        user_id = request.user.pk
        session_key = request.session.session_key or ""
        raw_last_id = request.headers.get("Last-Event-ID") or request.query_params.get("last_event_id")
        cursor: int | None = None
        if raw_last_id not in (None, ""):
            try:
                parsed = int(raw_last_id)
                if parsed >= 0:
                    cursor = parsed
            except (TypeError, ValueError):
                cursor = None

        subscription = stream_events.hub.subscribe(user_id)
        if subscription is None:
            raise ApiError(
                "TOO_MANY_STREAM_CONNECTIONS",
                "Too many active notification streams.",
                429,
            )

        try:
            baseline = cursor if cursor is not None else services.latest_notification_id(user_id)
        except Exception:
            stream_events.hub.unsubscribe(subscription)
            raise

        duration = max(0.01, float(getattr(settings, "NOTIFICATION_STREAM_DURATION_SECONDS", 300)))
        heartbeat = max(0.005, float(getattr(settings, "NOTIFICATION_STREAM_HEARTBEAT_SECONDS", 15)))
        session_check_interval = max(
            0.05,
            float(getattr(settings, "NOTIFICATION_STREAM_SESSION_CHECK_SECONDS", 15)),
        )
        queue_size = getattr(subscription.queue, "maxsize", 128)

        async def event_stream():
            started = time.monotonic()
            last_heartbeat = started
            last_session_check = started
            last_sent_notification_id = baseline
            sent_notification_ids: set[int] = set()
            try:
                yield stream_events.format_sse(
                    "connection.ready",
                    {
                        "last_event_id": baseline,
                        "heartbeat_seconds": heartbeat,
                        "duration_seconds": duration,
                    },
                )

                replay_payloads, replay_unread = await sync_to_async(
                    _replay_notification_payloads, thread_sensitive=True
                )(user_id, baseline)
                for payload in replay_payloads:
                    notification_id = int(payload["id"])
                    if notification_id in sent_notification_ids:
                        continue
                    sent_notification_ids.add(notification_id)
                    last_sent_notification_id = max(last_sent_notification_id, notification_id)
                    yield stream_events.format_sse(
                        "notification.created",
                        {"notification": payload, "unread_count": replay_unread},
                        event_id=notification_id,
                    )

                while True:
                    now = time.monotonic()
                    if now - started >= duration:
                        break
                    if subscription.overflowed:
                        yield stream_events.format_sse(
                            "connection.error",
                            {"code": "SLOW_CONSUMER", "message": "Reconnect to recover missed notifications."},
                        )
                        break

                    processed = 0
                    while processed < min(50, max(1, queue_size)):
                        try:
                            item = subscription.queue.get_nowait()
                        except Exception:
                            break
                        processed += 1
                        event_id = item.event_id
                        if item.event == "notification.created":
                            if event_id is None:
                                event_id = (item.data.get("notification") or {}).get("id")
                            if event_id is not None:
                                event_id = int(event_id)
                                if (
                                    event_id in sent_notification_ids
                                    or event_id <= last_sent_notification_id
                                ):
                                    continue
                                sent_notification_ids.add(event_id)
                                last_sent_notification_id = max(last_sent_notification_id, event_id)
                        yield stream_events.format_sse(item.event, item.data, event_id=event_id)

                    now = time.monotonic()
                    if now - last_heartbeat >= heartbeat:
                        yield ": ping\n\n"
                        last_heartbeat = now

                    if now - last_session_check >= session_check_interval:
                        valid = await sync_to_async(
                            session_is_valid_for_stream, thread_sensitive=True
                        )(user_id, session_key)
                        if not valid:
                            yield stream_events.format_sse(
                                "connection.error",
                                {"code": "SESSION_EXPIRED", "message": "Sign in again to continue notifications."},
                            )
                            break
                        last_session_check = now

                    now = time.monotonic()
                    deadline = started + duration
                    next_wake = min(
                        now + 0.25,
                        last_heartbeat + heartbeat,
                        last_session_check + session_check_interval,
                        deadline,
                    )
                    if processed:
                        next_wake = min(next_wake, now + 0.005)
                    delay = max(0.001, next_wake - now)
                    await asyncio.sleep(delay)
            except asyncio.CancelledError:
                raise
            finally:
                stream_events.hub.unsubscribe(subscription)

        response = StreamingHttpResponse(event_stream(), content_type="text/event-stream")
        response["Cache-Control"] = "no-cache, no-transform"
        response["X-Accel-Buffering"] = "no"
        response["Vary"] = "Cookie"
        return response


class NotificationSettingsView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        return Response(services.preference_payload(services.preference_for_user(request.user)))

    def patch(self, request):
        preference = services.update_preferences(request.user, request.data)
        return Response(services.preference_payload(preference))
