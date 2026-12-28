from rest_framework import status
from rest_framework.response import Response

from apps.accounts.roles import PermissionCode
from apps.events.models import Event
from apps.progression import services
from common.exceptions import ApiError
from common.permissions import SecureAPIView, require_permission


class AdminProgressionAdjustmentView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.SCORING_ADJUST)]

    def post(self, request):
        event_id = request.data.get("event_id")
        slug = request.data.get("event")
        event = None
        if event_id:
            event = Event.objects.filter(pk=event_id).first()
        elif slug:
            event = Event.objects.filter(slug=slug).first()
        if event is None:
            raise ApiError("NOT_FOUND", "Event not found.", 404)
        try:
            user_id = int(request.data.get("user_id"))
        except (TypeError, ValueError):
            raise ApiError(
                "VALIDATION_ERROR",
                "Some fields are invalid.",
                400,
                {"fields": {"user_id": ["Enter a user id."]}},
            )
        award = services.adjust_progress(
            request.user,
            event_id=event.pk,
            user_id=user_id,
            xp=request.data.get("xp"),
            reason=request.data.get("reason", ""),
            request=request,
        )
        return Response(
            {
                "id": award.pk,
                "user_id": award.user_id,
                "event_id": award.event_id,
                "xp_awarded": award.xp_awarded,
                "reason": award.reason,
                "awarded_by_id": award.awarded_by_id,
                "created_at": award.created_at.isoformat(),
                "progression": services.progression_payload(award.event_id, award.user_id),
            },
            status=status.HTTP_201_CREATED,
        )
