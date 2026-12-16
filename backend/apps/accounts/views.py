from django.conf import settings
from django.contrib.auth import logout as django_logout
from django.db import connection
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from apps.accounts import services
from apps.accounts.models import User
from apps.accounts.serializers import (
    LoginSerializer,
    MfaEnrollConfirmSerializer,
    MfaEnrollSerializer,
    MfaVerifySerializer,
    PasswordChangeSerializer,
    RegisterSerializer,
)
from common.exceptions import ApiError
from common.permissions import ActiveAccount, SecureAPIView


class HealthView(SecureAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
        except Exception:
            return Response({"status": "unavailable", "database": "error"}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        return Response({"status": "ok", "database": "ok"})


@method_decorator(ensure_csrf_cookie, name="dispatch")
class SessionView(SecureAPIView):
    permission_classes = [AllowAny]

    def get(self, request):
        user = request.user
        if not user or not user.is_authenticated or not user.is_active:
            raise ApiError("NOT_AUTHENTICATED", "Authentication is required.", 401)
        if user.is_administrator and not request.session.get("mfa_verified"):
            raise ApiError("NOT_AUTHENTICATED", "Authentication is required.", 401)
        return Response(services.session_payload(user, request))


class RegisterView(SecureAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        user = services.register_user(
            audience=data["audience"],
            full_name=data["full_name"],
            email=data["email"],
            password=data["password"],
            university=data["university"],
            registration_number=data.get("registration_number", ""),
            consent=data["consent"],
            request=request,
        )
        return Response(
            {
                "id": user.pk,
                "email": user.email,
                "full_name": user.full_name,
                "account_category": user.account_category,
                "account_status": user.account_status,
            },
            status=status.HTTP_201_CREATED,
        )


class LoginView(SecureAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        result = services.authenticate_password(
            request, serializer.validated_data["email"], serializer.validated_data["password"]
        )
        if result["mfa_required"]:
            return Response(result)
        user = User.objects.get(pk=request.session["_auth_user_id"])
        return Response({"mfa_required": False, "session": services.session_payload(user, request)})


class LogoutView(SecureAPIView):
    permission_classes = [IsAuthenticated, ActiveAccount]

    def post(self, request):
        services.logout_user(request)
        response = Response(status=status.HTTP_204_NO_CONTENT)
        response.delete_cookie(settings.SESSION_COOKIE_NAME)
        return response


class PasswordChangeView(SecureAPIView):
    permission_classes = [IsAuthenticated, ActiveAccount]

    def post(self, request):
        serializer = PasswordChangeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        services.change_password(
            request, request.user, data["current_password"], data["new_password"]
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class MfaEnrollView(SecureAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = MfaEnrollSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        result = services.start_mfa_enrollment(
            serializer.validated_data["challenge_token"], request=request
        )
        return Response(result)


class MfaEnrollConfirmView(SecureAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = MfaEnrollConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        result = services.confirm_mfa_enrollment(
            data["challenge_token"], data["code"], request=request
        )
        user = User.objects.get(pk=request.session["_auth_user_id"])
        return Response(
            {
                "mfa_required": False,
                "session": services.session_payload(user, request),
                "recovery_codes": result["recovery_codes"],
            },
            status=status.HTTP_200_OK,
        )


class MfaVerifyView(SecureAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = MfaVerifySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        services.verify_mfa_login(
            request,
            data["challenge_token"],
            code=data.get("code") or None,
            recovery_code=data.get("recovery_code") or None,
        )
        user = User.objects.get(pk=request.session["_auth_user_id"])
        return Response(
            {"mfa_required": False, "session": services.session_payload(user, request)}
        )
