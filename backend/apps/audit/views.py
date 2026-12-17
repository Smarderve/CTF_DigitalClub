from rest_framework.response import Response
from rest_framework import status

from apps.accounts.roles import PermissionCode
from apps.audit import retention
from apps.audit.models import AuditLog, RetentionHold, RetentionRun
from apps.events.models import Event
from common.exceptions import ApiError
from common.permissions import SecureAPIView, require_any_permission, require_permission


class AuditLogListView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.AUDIT_READ)]

    def get(self, request):
        qs = AuditLog.objects.select_related("actor")
        params = request.query_params
        if params.get("action"):
            qs = qs.filter(action_code__icontains=params["action"])
        if params.get("event"):
            event_filter = params["event"]
            if str(event_filter).isdigit():
                qs = qs.filter(event_id=int(event_filter))
            else:
                event = Event.objects.filter(slug=event_filter).first()
                qs = qs.filter(event_id=event.pk) if event else qs.none()
        if params.get("target_type"):
            qs = qs.filter(target_type=params["target_type"])
        if params.get("outcome"):
            qs = qs.filter(outcome=params["outcome"])
        try:
            limit = min(max(int(params.get("limit", 100)), 1), 200)
            page = max(int(params.get("page", 1)), 1)
        except (TypeError, ValueError):
            limit, page = 100, 1
        count = qs.count()
        start = (page - 1) * limit
        items = qs[start : start + limit]
        results = [
            {
                "id": entry.pk,
                "actor_id": entry.actor_id,
                "actor_username": entry.actor.username if entry.actor_id and entry.actor else None,
                "action_code": entry.action_code,
                "target_type": entry.target_type,
                "target_id": entry.target_id,
                "event_id": entry.event_id,
                "reason": entry.reason,
                "outcome": entry.outcome,
                "before_state": entry.before_state,
                "after_state": entry.after_state,
                "created_at": entry.created_at.isoformat(),
            }
            for entry in items
        ]
        return Response({"results": results, "count": count, "page": page, "limit": limit})


class RetentionRunView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.PARTICIPANT_MANAGE)]

    def get(self, request):
        qs = RetentionRun.objects.select_related("actor")[:200]
        return Response(
            {
                "results": [
                    {
                        "id": run.pk,
                        "run_at": run.run_at.isoformat(),
                        "actor_id": run.actor_id,
                        "category": run.category,
                        "affected_count": run.affected_count,
                        "skipped_count": run.skipped_count,
                        "details": run.details,
                    }
                    for run in qs
                ]
            }
        )

    def post(self, request):
        runs = retention.run_retention(actor=request.user, request=request)
        return Response(
            {
                "runs": [
                    {
                        "category": run.category,
                        "affected_count": run.affected_count,
                        "skipped_count": run.skipped_count,
                        "details": run.details,
                    }
                    for run in runs
                ],
                "count": len(runs),
            },
            status=status.HTTP_201_CREATED,
        )


def _hold_payload(hold):
    return {
        "id": hold.pk,
        "event_id": hold.event_id,
        "user_id": hold.user_id,
        "category": hold.category,
        "reason": hold.reason,
        "active": hold.closed_at is None,
        "opened_by_id": hold.opened_by_id,
        "opened_at": hold.opened_at.isoformat(),
        "closed_by_id": hold.closed_by_id,
        "closed_at": hold.closed_at.isoformat() if hold.closed_at else None,
    }


class RetentionHoldListCreateView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.PARTICIPANT_MANAGE)]

    def get(self, request):
        qs = RetentionHold.objects.all()
        if request.query_params.get("event"):
            qs = qs.filter(event_id=request.query_params["event"])
        if request.query_params.get("active") == "true":
            qs = qs.filter(closed_at__isnull=True)
        return Response({"results": [_hold_payload(hold) for hold in qs[:200]]})

    def post(self, request):
        try:
            event_id = int(request.data.get("event_id"))
        except (TypeError, ValueError):
            raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"event_id": ["Enter an event id."]}})
        user_id = request.data.get("user_id")
        if user_id is not None:
            try:
                user_id = int(user_id)
            except (TypeError, ValueError):
                raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"user_id": ["Enter a user id."]}})
        hold = retention.open_hold(
            request.user,
            event_id=event_id,
            category=request.data.get("category", "ALL"),
            user_id=user_id,
            reason=request.data.get("reason", ""),
            request=request,
        )
        return Response(_hold_payload(hold), status=status.HTTP_201_CREATED)


class RetentionHoldCloseView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.PARTICIPANT_MANAGE)]

    def post(self, request, pk: int):
        hold = retention.close_hold(request.user, pk, reason=request.data.get("reason", ""), request=request)
        return Response(_hold_payload(hold))


class SanitizedEventExportView(SecureAPIView):
    permission_classes = [require_any_permission(PermissionCode.EVENT_CONFIGURE, PermissionCode.EVENT_TRANSITION)]

    def get(self, request, pk: int):
        event = Event.objects.filter(pk=pk).first()
        if event is None:
            raise ApiError("NOT_FOUND", "Event not found.", 404)
        return Response(retention.sanitized_event_export(event))
