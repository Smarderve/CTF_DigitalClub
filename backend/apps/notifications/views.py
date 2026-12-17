from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.accounts.models import User
from apps.notifications import services
from common.permissions import SessionAccount, SecureAPIView


class NotificationListView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        queryset = services.notifications_for_user(request.user)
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


class NotificationReadView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def post(self, request, pk: int):
        notification = services.mark_notification_read(user=request.user, notification_id=pk)
        return Response(services.notification_payload(notification))


class NotificationReadAllView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def post(self, request):
        updated = services.mark_all_read(user=request.user)
        return Response({"updated": updated, "unread_count": services.unread_count_for_user(request.user)})
