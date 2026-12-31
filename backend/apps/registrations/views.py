import re

from django.http import FileResponse
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework import status
from rest_framework.throttling import ScopedRateThrottle

from apps.accounts.models import User
from apps.accounts.roles import PermissionCode
from apps.events.models import Event
from apps.registrations import participant, services
from apps.registrations.models import Registration, RegistrationStatus
from apps.registrations.serializers import (
    CancellationSerializer,
    DecisionSerializer,
    ExtensionSerializer,
    RegistrationCreateSerializer,
    VerificationCreateSerializer,
)
from common.exceptions import ApiError
from common.policy import (
    challenge_access_registrations,
    ensure_participant_access,
    event_is_playable,
)
from common.permissions import (
    ActiveAccount,
    SessionAccount,
    SecureAPIView,
    require_any_permission,
    require_permission,
)


def _owned_registration(user, pk: int) -> Registration:
    registration = (
        Registration.objects.select_related("event", "university", "user")
        .filter(pk=pk, user=user)
        .first()
    )
    if registration is None:
        raise ApiError("NOT_FOUND", "Application not found.", 404)
    return registration


def _admin_registration(pk: int) -> Registration:
    registration = (
        Registration.objects.select_related("event", "university", "user", "decided_by", "extended_by")
        .prefetch_related("verifications__verifier", "transitions__actor")
        .filter(pk=pk)
        .first()
    )
    if registration is None:
        raise ApiError("NOT_FOUND", "Application not found.", 404)
    return registration


class RegistrationCreateView(SecureAPIView):
    permission_classes = [IsAuthenticated, ActiveAccount]

    def post(self, request):
        serializer = RegistrationCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        registration = services.submit_application(
            request.user, serializer.validated_data["event"], request=request
        )
        return Response(services.participant_payload(registration), status=status.HTTP_201_CREATED)


class MyRegistrationsView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        queryset = Registration.objects.filter(user=request.user).select_related("event", "university")
        event_slug = request.query_params.get("event")
        if event_slug:
            queryset = queryset.filter(event__slug=event_slug)
        return Response(
            {
                "results": [services.participant_payload(item) for item in queryset],
                "count": queryset.count(),
            }
        )


class RegistrationDetailView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request, pk: int):
        registration = _owned_registration(request.user, pk)
        return Response(services.participant_payload(registration))

    def delete(self, request, pk: int):
        registration = services.cancel_registration(request.user, pk, request=request)
        return Response(services.participant_payload(registration))


class RegistrationCancelView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def post(self, request, pk: int):
        serializer = CancellationSerializer(data=request.data if request.data else {})
        serializer.is_valid(raise_exception=True)
        registration = services.cancel_registration(
            request.user, pk, reason=serializer.validated_data.get("reason", ""), request=request
        )
        return Response(services.participant_payload(registration))


class RegistrationOptionsView(SecureAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "public_metadata"

    def get(self, request, slug: str):
        event = Event.objects.filter(slug=slug).first()
        if event is None or event.state == Event.State.DRAFT:
            raise ApiError("NOT_FOUND", "Event not found.", 404)
        return Response(services.allocation_options_for_event(event))


class ConfiguredRegistrationOptionsView(SecureAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "public_metadata"

    def get(self, request):
        return Response(services.configured_registration_options())


class DashboardView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        return Response(participant.dashboard_payload(request.user))


class OnboardingCompleteView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def post(self, request):
        return Response(participant.set_onboarding_state(request.user, completed=True))


class OnboardingReplayView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def post(self, request):
        return Response(participant.set_onboarding_state(request.user, completed=False))


TOUR_VERSION_RE = re.compile(r"^[A-Za-z0-9._-]{1,20}$")


def _tour_version(value) -> str:
    version = str(value or "1").strip()
    if not TOUR_VERSION_RE.fullmatch(version):
        raise ApiError("VALIDATION_ERROR", "A valid walkthrough version is required.", 400)
    return version


class OnboardingTourStateView(SecureAPIView):
    """Per-user walkthrough state; ownership comes from the session only."""

    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        version = _tour_version(request.query_params.get("version"))
        return Response(participant.get_onboarding_tour_state(request.user, version))

    def patch(self, request):
        version = _tour_version(request.data.get("version"))
        changes = {}
        for key in ("completed", "dismissed", "started"):
            if key in request.data:
                if not isinstance(request.data[key], bool):
                    raise ApiError("VALIDATION_ERROR", f"{key} must be true or false.", 400)
                changes[key] = request.data[key]
        if "last_step" in request.data:
            value = request.data["last_step"]
            if isinstance(value, bool) or not isinstance(value, int) or value < 0:
                raise ApiError("VALIDATION_ERROR", "last_step must be a non-negative integer.", 400)
            changes["last_step"] = value
        if not changes:
            raise ApiError("VALIDATION_ERROR", "No walkthrough state fields were provided.", 400)
        return Response(participant.set_onboarding_tour_state(request.user, version, changes))


class CompetitionWorkspaceView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request, slug: str):
        return Response(participant.workspace_payload(request.user, slug))


class PublicCompetitionView(SecureAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "public_metadata"

    def get(self, request):
        return Response(participant.public_competition_payload(request.query_params.get("event")))


class ParticipantLeaderboardView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        return Response(participant.leaderboard_payload(request.user, request.query_params.get("event")))


class ParticipantChallengeResultsView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request, pk: int):
        return Response(participant.challenge_results_payload(request.user, pk))


def _require_approved_challenger(user):
    """Legacy challenger gate: a completed competitor registration is enough.

    Administrator approval is not a prerequisite for challenge access; guests
    and rejected, cancelled or expired registrations stay excluded.
    """
    role = participant.participant_role(user)
    if role != "CHALLENGER":
        raise ApiError("FORBIDDEN", "This area is only available to challengers.", 403)
    ensure_participant_access(user)
    registration = (
        challenge_access_registrations(user)
        .order_by("-submitted_at", "-id")
        .first()
    )
    if registration is None:
        raise ApiError(
            "FORBIDDEN",
            "You need an active challenger registration to access challenges.",
            403,
        )
    return registration


class ChallengesView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        registration = _require_approved_challenger(request.user)
        event = registration.event
        if not event_is_playable(event):
            return Response(
                {
                    "available": False,
                    "message": "The challenges will become available when the competition begins.",
                    "challenges": [],
                }
            )
        return Response({"available": True, "message": "Challenges are now available.", "challenges": []})


class SubmissionCreateView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def post(self, request):
        registration = _require_approved_challenger(request.user)
        if not event_is_playable(registration.event):
            raise ApiError("COMPETITION_NOT_ACTIVE", "The competition is not active.", 409)
        raise ApiError("NOT_FOUND", "Challenge not found.", 404)


class ChallengeDetailView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request, pk: int):
        _require_approved_challenger(request.user)
        raise ApiError("NOT_FOUND", "Challenge not found.", 404)


class HintListView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request, pk: int | None = None):
        _require_approved_challenger(request.user)
        return Response({"results": [], "count": 0})


class ChallengeAttachmentListView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request, pk: int):
        _require_approved_challenger(request.user)
        raise ApiError("NOT_FOUND", "Challenge not found.", 404)


class AdminRegistrationDocumentView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.REGISTRATION_REVIEW)]

    def get(self, request, pk: int):
        registration = _admin_registration(pk)
        if not registration.college_id_document:
            raise ApiError("NOT_FOUND", "No college ID document was uploaded.", 404)
        try:
            file_handle = registration.college_id_document.open("rb")
        except OSError:
            raise ApiError("NOT_FOUND", "The uploaded document is no longer available.", 404)
        from apps.audit import services as audit

        audit.record(
            actor=request.user,
            action_code="registration.document_downloaded",
            target_type="registration",
            target_id=registration.pk,
            event_id=registration.event_id,
            request=request,
            after={"document": "college_id"},
        )
        response = FileResponse(
            file_handle,
            as_attachment=True,
            filename=registration.college_id_original_name or "college-id",
            content_type=registration.college_id_content_type or "application/octet-stream",
        )
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response


class AdminRegistrationListView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.REGISTRATION_REVIEW)]

    def get(self, request):
        queryset = Registration.objects.select_related("event", "university", "user")
        params = request.query_params

        event_param = params.get("event")
        if event_param:
            if str(event_param).isdigit():
                event = Event.objects.filter(pk=int(event_param)).first()
            else:
                event = Event.objects.filter(slug=event_param).first()
            if event is None:
                raise ApiError("VALIDATION_ERROR", "Unknown event filter.", 400, {"fields": {"event": ["Event not found."]}})
            queryset = queryset.filter(event=event)

        university_param = params.get("university")
        if university_param:
            if not str(university_param).isdigit():
                raise ApiError("VALIDATION_ERROR", "Invalid university filter.", 400, {"fields": {"university": ["Enter a university id."]}})
            queryset = queryset.filter(university_id=int(university_param))

        audience = params.get("audience")
        if audience:
            if audience not in Registration.Audience.values:
                raise ApiError("VALIDATION_ERROR", "Invalid audience filter.", 400, {"fields": {"audience": ["Unknown audience."]}})
            queryset = queryset.filter(audience=audience)

        status_filter = params.get("status")
        if status_filter:
            if status_filter not in RegistrationStatus.values:
                raise ApiError("VALIDATION_ERROR", "Invalid status filter.", 400, {"fields": {"status": ["Unknown status."]}})
            queryset = queryset.filter(status=status_filter)

        try:
            page = max(int(params.get("page", 1)), 1)
            page_size = min(max(int(params.get("page_size", 50)), 1), 100)
        except (TypeError, ValueError):
            page = 1
            page_size = 50
        count = queryset.count()
        start = (page - 1) * page_size
        results = [services.admin_list_payload(item) for item in queryset[start : start + page_size]]
        return Response(
            {
                "results": results,
                "count": count,
                "page": page,
                "page_size": page_size,
                "pages": (count + page_size - 1) // page_size,
            }
        )


class AdminRegistrationDetailView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.REGISTRATION_REVIEW)]

    def get(self, request, pk: int):
        registration = _admin_registration(pk)
        return Response(services.admin_detail_payload(registration))


class AdminRegistrationVerificationView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.REGISTRATION_REVIEW)]

    def post(self, request, pk: int):
        serializer = VerificationCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        registration = _admin_registration(pk)
        payload = serializer.validated_data
        verification = services.record_verification(
            request.user,
            registration.pk,
            verification_type=payload["verification_type"],
            outcome=payload["outcome"],
            notes=payload.get("notes", ""),
            request=request,
        )
        registration = _admin_registration(pk)
        return Response(
            {
                "verification": services.verification_payload(verification),
                "registration": services.admin_detail_payload(registration),
            },
            status=status.HTTP_201_CREATED,
        )


class AdminRegistrationDecisionView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.REGISTRATION_DECIDE)]

    def post(self, request, pk: int):
        serializer = DecisionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.decide_registration(
            request.user,
            pk,
            decision=serializer.validated_data["decision"],
            reason=serializer.validated_data.get("reason", ""),
            request=request,
        )
        registration = _admin_registration(pk)
        return Response(services.admin_detail_payload(registration))


class AdminRegistrationExtendView(SecureAPIView):
    permission_classes = [require_any_permission(PermissionCode.REGISTRATION_REVIEW, PermissionCode.REGISTRATION_DECIDE)]

    def post(self, request, pk: int):
        serializer = ExtensionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.extend_reservation(
            request.user,
            pk,
            reason=serializer.validated_data["reason"],
            request=request,
        )
        registration = _admin_registration(pk)
        return Response(services.admin_detail_payload(registration))
