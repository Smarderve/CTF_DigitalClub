from django.conf import settings
from django.contrib.auth import logout as django_logout
from django.db import connection
from django.http import FileResponse
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle

from apps.accounts import services, usernames
from apps.accounts.models import User
from apps.accounts.serializers import (
    AccountDeactivateSerializer,
    AccountDeleteSerializer,
    EmailVerificationConfirmSerializer,
    ForgotPasswordSerializer,
    LoginSerializer,
    MfaEnrollConfirmSerializer,
    MfaEnrollSerializer,
    MfaRecoveryCodesSerializer,
    MfaVerifySerializer,
    PasswordChangeSerializer,
    ProfileUpdateSerializer,
    PublicListingPreferenceSerializer,
    RegisterSerializer,
    ResetPasswordSerializer,
)
from common.exceptions import ApiError
from common.permissions import ActiveAccount, SessionAccount, SecureAPIView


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
        return Response(services.session_payload(user, request))


class RegisterView(SecureAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "registration"

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        from apps.registrations import registration_flow, services as registration_services

        registration = registration_flow.register_account_and_application(
            first_name=data["first_name"],
            last_name=data["last_name"],
            username=data["username"],
            email=data["email"],
            phone_number=data["phone_number"],
            gender=data.get("gender", User.Gender.RATHER_NOT_SAY),
            password=data["password"],
            university=data.get("university"),
            other_university=data.get("other_university", ""),
            audience=data["audience"],
            consent=data["consent"],
            request=request,
        )
        user = registration.user
        services.complete_login(request, user, mfa_verified=False)
        verification = services.issue_email_verification(user, request=request)
        from apps.audit import services as audit

        audit.record(
            actor=user,
            action_code="auth.login",
            target_type="user",
            target_id=user.pk,
            request=request,
            after={"method": "password", "after_registration": True},
        )
        return Response(
            {
                "id": user.pk,
                "username": user.username,
                "email": user.email,
                "first_name": user.first_name,
                "last_name": user.last_name,
                "full_name": user.full_name,
                "phone_number": user.phone_number,
                "account_category": user.account_category,
                "account_status": user.account_status,
                "application": registration_services.participant_payload(registration),
                "email_verification_sent": bool(verification.get("sent")),
                "session": services.session_payload(user, request),
                "message": ("Account created and approved for development testing." if __import__("common.policy", fromlist=["development_mode"]).development_mode() else "Account created. You can access the competition while the organisers review your registration."),
            },
            status=status.HTTP_201_CREATED,
        )


class UsernameAvailabilityView(SecureAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "username_availability"

    def get(self, request):
        raw = request.query_params.get("username", "")
        cleaned = usernames.normalize_username(raw)
        available, message = usernames.username_available(cleaned)
        suggestions = [] if available else usernames.suggest_usernames(cleaned, limit=4)
        return Response(
            {
                "username": cleaned,
                "available": available,
                "message": message,
                "suggestions": suggestions,
            }
        )


class LoginView(SecureAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        result = services.authenticate_password(
            request, serializer.validated_data["identifier"], serializer.validated_data["password"]
        )
        if result["mfa_required"]:
            return Response(result)
        user = User.objects.get(pk=request.session["_auth_user_id"])
        return Response({"mfa_required": False, "session": services.session_payload(user, request)})


class AccountPreferencesView(SecureAPIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response({"public_listing_opt_out": request.user.public_listing_opt_out})

    def patch(self, request):
        serializer = PublicListingPreferenceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        request.user.public_listing_opt_out = serializer.validated_data["public_listing_opt_out"]
        request.user.save(update_fields=["public_listing_opt_out", "updated_at"])
        return Response({"public_listing_opt_out": request.user.public_listing_opt_out})


class ProfileView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        return Response(services.account_profile_payload(request.user))

    def patch(self, request):
        serializer = ProfileUpdateSerializer(data=request.data, context={"user": request.user})
        serializer.is_valid(raise_exception=True)
        return Response(services.update_account_profile(request.user, serializer.validated_data, request=request))


class ProfileUsernameAvailabilityView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        raw = request.query_params.get("username", "")
        cleaned = usernames.normalize_username(raw)
        if cleaned == request.user.username:
            return Response({"username": cleaned, "available": True, "message": "This is your current username.", "suggestions": []})
        available, message = usernames.username_available(cleaned)
        suggestions = [] if available else usernames.suggest_usernames(cleaned, limit=4)
        return Response({"username": cleaned, "available": available, "message": message, "suggestions": suggestions})


class ProfilePhotoView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def post(self, request):
        upload = request.FILES.get("photo") or request.FILES.get("profile_photo")
        return Response(services.save_profile_photo(request.user, upload, request=request))

    def delete(self, request):
        return Response(services.remove_profile_photo(request.user, request=request))


class AvatarView(SecureAPIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, user_id: int):
        target = User.objects.filter(pk=user_id).first()
        if target is None or not target.profile_photo:
            raise ApiError("NOT_FOUND", "Profile photo not found.", 404)
        if target.pk != request.user.pk:
            if (
                not target.is_active
                or target.account_status != User.AccountStatus.ACTIVE
                or target.public_listing_opt_out
                or target.is_administrator
            ):
                raise ApiError("NOT_FOUND", "Profile photo not found.", 404)
        extension = target.profile_photo.name.rsplit(".", 1)[-1].lower() if "." in target.profile_photo.name else ""
        content_type = services.AVATAR_CONTENT_TYPES.get(f".{extension}", "application/octet-stream")
        try:
            handle = target.profile_photo.open("rb")
        except OSError:
            raise ApiError("NOT_FOUND", "Profile photo not found.", 404)
        response = FileResponse(handle, content_type=content_type)
        response["Cache-Control"] = "private, max-age=60"
        return response


class ParticipantSearchView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "participant_search"

    def get(self, request):
        results = services.search_participants(request.query_params.get("q", ""))
        return Response({"results": results, "count": len(results)})


class PublicParticipantProfileView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "participant_search"

    def get(self, request, username: str):
        return Response(services.public_participant_profile(username))


class LogoutView(SecureAPIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        services.logout_user(request)
        response = Response(status=status.HTTP_204_NO_CONTENT)
        response.delete_cookie(
            settings.SESSION_COOKIE_NAME,
            path=getattr(settings, "SESSION_COOKIE_PATH", "/"),
            domain=getattr(settings, "SESSION_COOKIE_DOMAIN", None),
            samesite=getattr(settings, "SESSION_COOKIE_SAMESITE", "Lax"),
        )
        return response


class PasswordChangeView(SecureAPIView):
    permission_classes = [IsAuthenticated]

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


class PasswordForgotView(SecureAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "password_reset"

    def post(self, request):
        serializer = ForgotPasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        message = services.request_password_reset(
            serializer.validated_data["identifier"], request=request
        )
        return Response({"message": message}, status=status.HTTP_200_OK)


class PasswordResetView(SecureAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "password_reset_confirm"

    def post(self, request):
        serializer = ResetPasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        services.reset_password(request, data["token"], data["new_password"])
        return Response(
            {"message": "Password reset. Log in with your new password."},
            status=status.HTTP_200_OK,
        )


class EmailVerificationRequestView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "email_verification"

    def post(self, request):
        message = services.resend_email_verification(request.user, request=request)
        return Response({"message": message}, status=status.HTTP_200_OK)


class EmailVerificationConfirmView(SecureAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "email_verification_confirm"

    def post(self, request):
        serializer = EmailVerificationConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        result = services.verify_email_token(
            request, serializer.validated_data["token"]
        )
        return Response(result, status=status.HTTP_200_OK)


class AccountDeactivateView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def post(self, request):
        serializer = AccountDeactivateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        services.deactivate_account(
            request, request.user, data["current_password"], data["confirm"]
        )
        services.logout_user(request)
        response = Response(status=status.HTTP_204_NO_CONTENT)
        response.delete_cookie(
            settings.SESSION_COOKIE_NAME,
            path=getattr(settings, "SESSION_COOKIE_PATH", "/"),
            domain=getattr(settings, "SESSION_COOKIE_DOMAIN", None),
            samesite=getattr(settings, "SESSION_COOKIE_SAMESITE", "Lax"),
        )
        return response


class AccountDeleteView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def post(self, request):
        serializer = AccountDeleteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        services.delete_account(
            request, request.user, data["current_password"], data["confirm"]
        )
        services.logout_user(request)
        response = Response(status=status.HTTP_204_NO_CONTENT)
        response.delete_cookie(
            settings.SESSION_COOKIE_NAME,
            path=getattr(settings, "SESSION_COOKIE_PATH", "/"),
            domain=getattr(settings, "SESSION_COOKIE_DOMAIN", None),
            samesite=getattr(settings, "SESSION_COOKIE_SAMESITE", "Lax"),
        )
        return response


class MfaRecoveryCodesView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "mfa_management"

    def post(self, request):
        serializer = MfaRecoveryCodesSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        codes = services.regenerate_mfa_recovery_codes(
            request, request.user, serializer.validated_data["current_password"]
        )
        return Response({"recovery_codes": codes}, status=status.HTTP_200_OK)
