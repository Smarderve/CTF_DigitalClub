from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework import status

from apps.accounts.roles import PermissionCode
from apps.events import services
from apps.events.models import Event
from apps.events.serializers import EventPatchSerializer, EventTransitionSerializer, EventWriteSerializer
from common.permissions import RequiresAnyAdminAccess, SessionAccount, SecureAPIView, require_permission


class EventPublicListView(SecureAPIView):
    permission_classes = [AllowAny]

    def get(self, request):
        events = services.list_public_events()
        return Response({"results": [services.event_public_payload(event) for event in events]})


class EventPublicDetailView(SecureAPIView):
    permission_classes = [AllowAny]

    def get(self, request, slug: str):
        event = services.get_public_event(slug)
        return Response(services.event_public_payload(event))


class EventAvailabilityView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request, slug: str):
        from apps.registrations import services as registration_services

        event = services.get_public_event(slug)
        return Response(registration_services.availability_for_user(request.user, event))


class AdminEventListCreateView(SecureAPIView):
    def get_permissions(self):
        if self.request.method == "POST":
            return [require_permission(PermissionCode.EVENT_CONFIGURE)()]
        return [RequiresAnyAdminAccess()]

    def get(self, request):
        events = Event.objects.select_related("created_by", "responsible_administrator").order_by("-created_at", "-id")
        return Response({"results": [services.event_admin_payload(event) for event in events]})

    def post(self, request):
        serializer = EventWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        event = services.create_event(request.user, data, request=request)
        event = Event.objects.select_related("created_by", "responsible_administrator").get(pk=event.pk)
        return Response(services.event_admin_payload(event), status=status.HTTP_201_CREATED)


class AdminEventDetailView(SecureAPIView):
    def get_permissions(self):
        if self.request.method in ("PATCH", "PUT"):
            return [require_permission(PermissionCode.EVENT_CONFIGURE)()]
        return [RequiresAnyAdminAccess()]

    def get(self, request, pk: int):
        event = Event.objects.select_related("created_by", "responsible_administrator").filter(pk=pk).first()
        if event is None:
            from common.exceptions import ApiError

            raise ApiError("NOT_FOUND", "Event not found.", 404)
        return Response(services.event_admin_payload(event))

    def patch(self, request, pk: int):
        serializer = EventPatchSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        force = bool(data.pop("force", False))
        reason = data.pop("reason", "")
        event = services.update_event(request.user, pk, data, request=request, force=force, reason=reason)
        event = Event.objects.select_related("created_by", "responsible_administrator").get(pk=event.pk)
        return Response(services.event_admin_payload(event))


class AdminEventTransitionView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.EVENT_TRANSITION)]

    def post(self, request, pk: int):
        serializer = EventTransitionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        previous = Event.objects.filter(pk=pk).values_list("state", flat=True).first()
        event = services.transition_event(
            request.user,
            pk,
            serializer.validated_data["to_state"],
            reason=serializer.validated_data.get("reason", ""),
            request=request,
        )
        event = Event.objects.select_related("created_by", "responsible_administrator").get(pk=event.pk)
        payload = services.event_admin_payload(event)
        payload["previous_state"] = previous
        return Response(payload)


class AdminEventStatisticsView(SecureAPIView):
    permission_classes = [RequiresAnyAdminAccess]

    def get(self, request, pk: int):
        event = Event.objects.filter(pk=pk).first()
        if event is None:
            from common.exceptions import ApiError

            raise ApiError("NOT_FOUND", "Event not found.", 404)
        return Response(services.event_statistics(event))


class AdminEventScoreboardFreezeView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.LEADERBOARD_MANAGE)]

    def patch(self, request, pk: int):
        from common.exceptions import ApiError

        if "enabled" not in request.data:
            raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"enabled": ["This field is required."]}})
        event = services.set_scoreboard_freeze(
            request.user, pk, bool(request.data.get("enabled")), reason=request.data.get("reason", ""), request=request
        )
        event = Event.objects.select_related("created_by", "responsible_administrator").get(pk=event.pk)
        return Response(services.event_admin_payload(event))


class AdminEventPublishResultsView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.LEADERBOARD_MANAGE)]

    def post(self, request, pk: int):
        event = services.publish_results(request.user, pk, reason=request.data.get("reason", ""), request=request)
        event = Event.objects.select_related("created_by", "responsible_administrator").get(pk=event.pk)
        return Response(services.event_admin_payload(event))


class AdminEventProcessNotificationsView(SecureAPIView):
    permission_classes = [RequiresAnyAdminAccess]

    def post(self, request, pk: int):
        from apps.notifications import services as notification_services

        notification_services.process_scheduled_notifications()
        return Response({"processed": True})
