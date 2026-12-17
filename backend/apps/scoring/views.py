from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status

from apps.accounts.roles import PermissionCode
from apps.events.models import Event
from apps.scoring import services
from apps.scoring.models import ScoreAdjustment
from common.exceptions import ApiError
from common.permissions import SessionAccount, SecureAPIView, require_permission


class AdminLeaderboardView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.LEADERBOARD_MANAGE)]

    def get(self, request):
        event = _event_from_params(request)
        results = services.leaderboard(event, public=False)
        feed = services.public_feed(event)
        return Response(
            {
                "event": {"id": event.pk, "slug": event.slug, "name": event.name, "scoreboard_freeze_enabled": event.scoreboard_freeze_enabled},
                "results": results,
                "count": len(results),
                "frozen": event.scoreboard_freeze_enabled and event.results_published_at is None,
                "activity": services.public_feed(event) if not (event.scoreboard_freeze_enabled and event.results_published_at is None) else [],
                "internal_live_view": True,
            }
        )


def _event_from_params(request, *, required=True):
    event_id = request.query_params.get("event_id") or request.data.get("event_id")
    slug = request.query_params.get("event") or request.data.get("event")
    event = None
    if event_id:
        event = Event.objects.filter(pk=event_id).first()
    elif slug:
        event = Event.objects.filter(slug=slug).first()
    if event is None and not required:
        event = Event.objects.order_by("-id").first()
    if event is None:
        raise ApiError("NOT_FOUND", "Event not found.", 404)
    return event


class AdminAdjustmentListCreateView(SecureAPIView):
    def get_permissions(self):
        if self.request.method == "POST":
            return [require_permission(PermissionCode.SCORING_ADJUST)()]
        return [require_permission(PermissionCode.LEADERBOARD_MANAGE)()]

    def get(self, request):
        qs = ScoreAdjustment.objects.select_related("event", "user", "requested_by", "approved_by")
        event_id = request.query_params.get("event_id") or request.query_params.get("event")
        if event_id:
            if str(event_id).isdigit():
                qs = qs.filter(event_id=int(event_id))
            else:
                qs = qs.filter(event__slug=event_id)
        return Response({"results": [services.adjustment_payload(item) for item in qs[:200]]})

    def post(self, request):
        event = _event_from_params(request)
        try:
            user_id = int(request.data.get("user_id"))
            points = int(request.data.get("points"))
        except (TypeError, ValueError):
            raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"points": ["Enter a user id and integer points."]}})
        adjustment = services.request_adjustment(
            request.user,
            event_id=event.pk,
            user_id=user_id,
            points=points,
            reason=request.data.get("reason", ""),
            request=request,
        )
        return Response(services.adjustment_payload(adjustment), status=status.HTTP_201_CREATED)


class AdminAdjustmentApproveView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.SCORING_ADJUST)]

    def post(self, request, pk: int):
        adjustment = services.approve_adjustment(request.user, pk, request=request)
        return Response(services.adjustment_payload(adjustment))


class AdminAdjustmentRejectView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.SCORING_ADJUST)]

    def post(self, request, pk: int):
        adjustment = services.reject_adjustment(request.user, pk, reason=request.data.get("reason", ""), request=request)
        return Response(services.adjustment_payload(adjustment))


class AdminRevalueChallengeView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.SCORING_CONFIGURE)]

    def post(self, request, pk: int):
        config = {key: request.data.get(key) for key in ("points_mode", "fixed_points", "initial_points", "minimum_points", "decay_span") if key in request.data}
        created = services.revalue_challenge(request.user, pk, config=config, reason=request.data.get("reason", ""), request=request)
        return Response({"challenge_id": pk, "ledger_entries_created": created})


class AdminReconcileView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.SCORING_CONFIGURE)]

    def get(self, request):
        event = _event_from_params(request)
        return Response(services.reconcile_event(event))
