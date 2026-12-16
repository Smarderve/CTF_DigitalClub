from rest_framework import status
from rest_framework.response import Response

from apps.accounts import services
from apps.accounts.models import User
from apps.accounts.roles import PermissionCode, role_bundles_payload
from apps.accounts.serializers import AccessGrantSerializer, AccessRevokeSerializer
from apps.accounts.roles import ALL_PERMISSION_CODES
from common.permissions import RequiresAnyAdminAccess, SecureAPIView, require_permission


class AdminOverviewView(SecureAPIView):
    permission_classes = [RequiresAnyAdminAccess]

    def get(self, request):
        return Response(services.admin_overview_payload())


class RolesView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.ADMIN_MANAGE)]

    def get(self, request):
        return Response(
            {
                "role_bundles": role_bundles_payload(),
                "permission_codes": sorted(ALL_PERMISSION_CODES),
            }
        )


class GrantAccessView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.ADMIN_MANAGE)]

    def post(self, request):
        serializer = AccessGrantSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        target = services.grant_access(
            request.user,
            data["user_id"],
            role=data.get("role"),
            permission_code=data.get("permission_code"),
            reason=data.get("reason", ""),
            request=request,
        )
        target.refresh_from_db()
        target.clear_permission_cache()
        return Response(
            {
                "user_id": target.pk,
                "roles": sorted(target._active_role_names()),
                "permissions": target.get_permission_codes(),
            },
            status=status.HTTP_201_CREATED,
        )


class RevokeAccessView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.ADMIN_MANAGE)]

    def post(self, request):
        serializer = AccessRevokeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        target = services.revoke_access(
            request.user,
            data["user_id"],
            role=data.get("role"),
            permission_code=data.get("permission_code"),
            reason=data.get("reason", ""),
            request=request,
        )
        target.refresh_from_db()
        target.clear_permission_cache()
        return Response(
            {
                "user_id": target.pk,
                "roles": sorted(target._active_role_names()),
                "permissions": target.get_permission_codes(),
            }
        )
