"""Shared DRF base classes, CSRF enforcement and permission-code checks."""

from django.middleware.csrf import CsrfViewMiddleware
from rest_framework import permissions
from rest_framework.views import APIView

from common.exceptions import ApiError
from common.policy import account_can_participate, development_mode, ensure_participant_access


class _CSRFCheck(CsrfViewMiddleware):
    def _reject(self, request, reason):
        return reason


def enforce_csrf(request) -> None:
    """Enforce CSRF on every unsafe request, including anonymous endpoints.

    DRF APIViews are CSRF-exempt at the middleware layer; DRF's
    SessionAuthentication only checks CSRF for already authenticated users.
    Login, registration and MFA endpoints therefore need an explicit check.
    """
    if request.method in ("GET", "HEAD", "OPTIONS", "TRACE"):
        return
    django_request = getattr(request, "_request", request)
    # Always exercise real CSRF validation, including with Django's test client.
    django_request._dont_enforce_csrf_checks = False
    check = _CSRFCheck(lambda _request: None)
    check.process_request(django_request)
    reason = check.process_view(django_request, None, (), {})
    if reason:
        raise ApiError(
            "CSRF_FAILED",
            "CSRF verification failed. Refresh the page and try again.",
            403,
        )


class SecureAPIView(APIView):
    """APIView that enforces CSRF for every state-changing request."""

    def initial(self, request, *args, **kwargs):
        enforce_csrf(request)
        super().initial(request, *args, **kwargs)


class ActiveAccount(permissions.BasePermission):
    message = "Account is not active."

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            return False
        if not account_can_participate(user):
            raise ApiError("ACCOUNT_INACTIVE", "This account is not active.", 403)
        return True


class SessionAccount(permissions.BasePermission):
    """Authenticated account that may still be awaiting registration approval."""

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            raise ApiError("NOT_AUTHENTICATED", "Authentication is required.", 401)
        if development_mode():
            # Development policy: repair legacy pending accounts and make sure a
            # usable registration exists before the endpoint runs.
            ensure_participant_access(user)
        if not user.is_active or user.account_status not in ("ACTIVE", "PENDING_VERIFICATION"):
            raise ApiError("ACCOUNT_INACTIVE", "This account is not active.", 403)
        return True


def _require_password_changed(user) -> None:
    if getattr(user, "must_change_password", False):
        raise ApiError(
            "PASSWORD_CHANGE_REQUIRED",
            "Change your temporary password before continuing.",
            403,
        )


class RequiresPermission(permissions.BasePermission):
    """Checks one permission code and requires MFA for administrator sessions."""

    permission_code = None

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            raise ApiError("NOT_AUTHENTICATED", "Authentication is required.", 401)
        if not user.is_active or user.account_status != "ACTIVE":
            raise ApiError("ACCOUNT_INACTIVE", "This account is not active.", 403)
        _require_password_changed(user)
        code = getattr(view, "required_permission", None) or self.permission_code
        if not code or not user.has_permission(code):
            raise ApiError("FORBIDDEN", "You do not have permission to perform this action.", 403)
        if not development_mode() and not request.session.get("mfa_verified"):
            raise ApiError("MFA_REQUIRED", "Multi-factor authentication is required for administrative access.", 403)
        return True


class RequiresAnyPermission(permissions.BasePermission):
    """Checks that the actor holds at least one of a list of permission codes."""

    permission_codes = ()

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            raise ApiError("NOT_AUTHENTICATED", "Authentication is required.", 401)
        if not user.is_active or user.account_status != "ACTIVE":
            raise ApiError("ACCOUNT_INACTIVE", "This account is not active.", 403)
        _require_password_changed(user)
        codes = getattr(view, "required_permissions", None) or self.permission_codes
        if not any(user.has_permission(code) for code in codes):
            raise ApiError("FORBIDDEN", "You do not have permission to perform this action.", 403)
        if not development_mode() and not request.session.get("mfa_verified"):
            raise ApiError("MFA_REQUIRED", "Multi-factor authentication is required for administrative access.", 403)
        return True


class RequiresAnyAdminAccess(permissions.BasePermission):
    """Allows any administrator with a confirmed MFA session."""

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            raise ApiError("NOT_AUTHENTICATED", "Authentication is required.", 401)
        if not user.is_active or user.account_status != "ACTIVE":
            raise ApiError("ACCOUNT_INACTIVE", "This account is not active.", 403)
        if not user.is_administrator:
            raise ApiError("FORBIDDEN", "Administrator access is required.", 403)
        _require_password_changed(user)
        if not development_mode() and not request.session.get("mfa_verified"):
            raise ApiError("MFA_REQUIRED", "Multi-factor authentication is required for administrative access.", 403)
        return True


def require_permission(code: str):
    """Return a permission class for a specific permission code."""
    if code not in _VALID_CODES:
        raise ValueError(f"Unknown permission code: {code}")
    return type("Requires_" + code.replace(".", "_"), (RequiresPermission,), {"permission_code": code})


def require_any_permission(*codes: str):
    """Return a permission class that accepts any one of the given codes."""
    for code in codes:
        if code not in _VALID_CODES:
            raise ValueError(f"Unknown permission code: {code}")
    return type(
        "RequiresAny_" + "_".join(code.replace(".", "_") for code in codes),
        (RequiresAnyPermission,),
        {"permission_codes": tuple(codes)},
    )


# Imported lazily to avoid import cycles at module import time.
from apps.accounts.roles import ALL_PERMISSION_CODES as _VALID_CODES  # noqa: E402
