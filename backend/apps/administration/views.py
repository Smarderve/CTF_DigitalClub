from django.http import HttpResponse
from rest_framework import status
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle

from apps.accounts import services
from apps.accounts.models import User
from apps.accounts.roles import PermissionCode, ALL_PERMISSION_CODES, role_bundles_payload
from apps.accounts.serializers import AccessGrantSerializer, AccessRevokeSerializer
from apps.administration import services as admin_services
from apps.certificates import services as cert_services
from apps.tickets import services as ticket_services
from common.permissions import RequiresAnyAdminAccess, SecureAPIView, require_permission, require_any_permission


class AdminOverviewView(SecureAPIView):
    permission_classes = [RequiresAnyAdminAccess]

    def get(self, request):
        return Response(services.admin_overview_payload())


class AdminDashboardView(SecureAPIView):
    permission_classes = [RequiresAnyAdminAccess]

    def get(self, request):
        return Response(admin_services.dashboard_payload())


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


class AdminUsersView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.PARTICIPANT_MANAGE)]

    def get(self, request):
        return Response(admin_services.admin_users_payload(request.user, request.query_params))


class AdminCreateAdministratorView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.ADMIN_MANAGE)]

    def post(self, request):
        user = admin_services.create_administrator(request.user, request.data or {}, request=request)
        return Response(
            {
                "id": user.pk,
                "username": user.username,
                "email": user.email,
                "full_name": user.full_name,
                "role": (user.role_assignments.filter(revoked_at__isnull=True).values_list("role", flat=True).first()),
            },
            status=status.HTTP_201_CREATED,
        )


class AdminUserDetailView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.PARTICIPANT_MANAGE)]

    def get(self, request, pk: int):
        return Response(admin_services.admin_user_detail(request.user, pk))

    def patch(self, request, pk: int):
        user = admin_services.update_admin_user(request.user, pk, request.data, request=request)
        return Response({"id": user.pk, "full_name": user.full_name, "phone_number": user.phone_number, "university_id": user.university_id})


class AdminUserStatusView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.PARTICIPANT_MANAGE)]

    def post(self, request, pk: int):
        user = admin_services.set_admin_user_status(
            request.user, pk, request.data.get("status", ""), reason=request.data.get("reason", ""), request=request
        )
        return Response({"id": user.pk, "account_status": user.account_status, "is_active": user.is_active})


class AdminUserPasswordResetView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.PARTICIPANT_MANAGE)]

    def post(self, request, pk: int):
        result = admin_services.reset_admin_user_password(request.user, pk, request=request)
        return Response(result)


class AdminUserSessionsView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.PARTICIPANT_MANAGE)]

    def post(self, request, pk: int):
        return Response(admin_services.revoke_admin_user_sessions(request.user, pk, request=request))


class AdminGlobalSearchView(SecureAPIView):
    permission_classes = [RequiresAnyAdminAccess]

    def get(self, request):
        return Response(admin_services.admin_search(request.user, request.query_params.get("q", "")))


class AdminCertificatesView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.CERTIFICATE_MANAGE)]

    def get(self, request):
        return Response(admin_services.admin_certificates_payload(request.user, request.query_params))


class AdminCertificateIssueView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.CERTIFICATE_MANAGE)]

    def post(self, request):
        result = admin_services.issue_admin_certificates(
            request.user, request.data.get("registration_ids") or request.data.get("recipient_ids") or [],
            request=request,
        )
        return Response(result, status=status.HTTP_201_CREATED)


class AdminCertificatePreviewView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.CERTIFICATE_MANAGE)]

    def post(self, request):
        pdf = admin_services.preview_admin_certificate(request.user, request.data)
        response = HttpResponse(pdf, content_type="application/pdf")
        response["Content-Disposition"] = 'inline; filename="certificate-preview.pdf"'
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response


class AdminCertificateRevokeView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.CERTIFICATE_MANAGE)]

    def post(self, request, pk: int):
        result = admin_services.revoke_admin_certificate(request.user, pk, reason=request.data.get("reason", ""), request=request)
        return Response(result)


class AdminReportsView(SecureAPIView):
    permission_classes = [RequiresAnyAdminAccess]

    def get(self, request):
        return Response(admin_services.reports_catalog(request.user))


class AdminReportExportView(SecureAPIView):
    permission_classes = [RequiresAnyAdminAccess]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "report_export"

    def get(self, request):
        report_type = request.query_params.get("type") or request.query_params.get("report")
        fmt = request.query_params.get("format", "csv")
        content, content_type, filename = admin_services.export_report(
            request.user, report_type, fmt, request.query_params, request=request
        )
        response = HttpResponse(content, content_type=content_type)
        disposition = "attachment"
        response["Content-Disposition"] = f'{disposition}; filename="{filename}"'
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response


class AdminSettingsView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.EVENT_CONFIGURE)]

    def get(self, request):
        return Response(admin_services.settings_payload(request.user, request.query_params))


class AdminAuditView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.AUDIT_READ)]

    def get(self, request):
        from apps.audit.views import AuditLogListView
        return AuditLogListView().get(request)
