import json
import time

from django.conf import settings
from django.db import close_old_connections
from django.http import StreamingHttpResponse
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.notifications import live, services
from common.permissions import SessionAccount, SecureAPIView


class NotificationListView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        services.process_scheduled_notifications()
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
        from common.exceptions import ApiError

        notification = (
            services.base_queryset_for_user(request.user).filter(pk=pk).first()
        )
        if notification is None:
            raise ApiError("NOT_FOUND", "Notification not found.", 404)
        return Response(services.notification_payload(notification))


class NotificationCountView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        services.process_scheduled_notifications()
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


class NotificationStreamView(SecureAPIView):
    """Server-Sent Events stream of new live challenge announcements.

    Each connection starts from the user's latest notification id, so old
    announcements are never replayed after a refresh or reconnect.
    """

    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        user_id = request.user.pk
        baseline = live.latest_notification_id(user_id)

        duration = float(getattr(settings, "NOTIFICATION_STREAM_DURATION_SECONDS", 50))
        interval = float(getattr(settings, "NOTIFICATION_STREAM_POLL_SECONDS", 0.75))

        def event_stream():
            last_id = baseline
            started = time.monotonic()
            last_beat = started
            try:
                while time.monotonic() - started < duration:
                    rows, last_id = live.live_notifications_after(user_id, last_id)
                    for row in rows:
                        payload = services.notification_payload(row)
                        yield "event: live-announcement\ndata: " + json.dumps(payload, separators=(",", ":")) + "\n\n"
                    now = time.monotonic()
                    if now - last_beat >= 10:
                        yield ": ping\n\n"
                        last_beat = now
                    if not rows and time.monotonic() - started < duration:
                        time.sleep(interval)
            finally:
                close_old_connections()

        response = StreamingHttpResponse(event_stream(), content_type="text/event-stream")
        response["Cache-Control"] = "no-cache, no-transform"
        response["X-Accel-Buffering"] = "no"
        return response


class NotificationSettingsView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        return Response(services.preference_payload(services.preference_for_user(request.user)))

    def patch(self, request):
        preference = services.update_preferences(request.user, request.data)
        return Response(services.preference_payload(preference))
