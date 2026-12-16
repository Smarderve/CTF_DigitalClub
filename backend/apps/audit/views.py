from rest_framework.response import Response

from apps.accounts.roles import PermissionCode
from apps.audit.models import AuditLog
from common.permissions import SecureAPIView, require_permission


class AuditLogListView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.AUDIT_READ)]

    def get(self, request):
        try:
            limit = min(max(int(request.query_params.get("limit", 100)), 1), 200)
        except (TypeError, ValueError):
            limit = 100
        queryset = AuditLog.objects.select_related("actor").all()[:limit]
        results = [
            {
                "id": entry.pk,
                "actor_id": entry.actor_id,
                "action_code": entry.action_code,
                "target_type": entry.target_type,
                "target_id": entry.target_id,
                "reason": entry.reason,
                "outcome": entry.outcome,
                "created_at": entry.created_at.isoformat(),
            }
            for entry in queryset
        ]
        return Response({"results": results, "count": AuditLog.objects.count()})
