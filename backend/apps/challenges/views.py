from django.http import FileResponse
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework import status

from apps.accounts.roles import PermissionCode
from apps.challenges import services
from apps.challenges.models import Challenge, ChallengeAttachment, Hint
from apps.events.models import Event
from apps.registrations.models import RegistrationStatus
from apps.registrations.participant import participant_role
from common.exceptions import ApiError
from common.policy import (
    account_can_participate,
    approved_registration_statuses,
    ensure_participant_access,
    event_is_playable,
    registration_is_approved,
)
from common.permissions import RequiresAnyAdminAccess, SessionAccount, SecureAPIView, require_permission


def _eligible(user, event=None):
    if participant_role(user) != "CHALLENGER":
        raise ApiError("FORBIDDEN", "This area is only available to challengers.", 403)
    ensure_participant_access(user, event=event)
    queryset = user.event_registrations.select_related("event").filter(status__in=approved_registration_statuses())
    if event is not None:
        queryset = queryset.filter(event=event)
    registration = queryset.order_by("-submitted_at", "-id").first()
    if registration is None or not registration_is_approved(registration) or not account_can_participate(user):
        if event is not None:
            raise ApiError("FORBIDDEN", "Your registration must be approved for this competition before you can access challenges.", 403)
        raise ApiError("FORBIDDEN", "Your registration must be approved before you can access challenges.", 403)
    return registration


class PublicChallengeMetadataView(SecureAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request, slug: str):
        event = Event.objects.filter(slug=slug).first()
        if event is None or event.state == Event.State.DRAFT:
            raise ApiError("NOT_FOUND", "Event not found.", 404)
        return Response({"event": {"id": event.pk, "slug": event.slug, "name": event.name}, "results": services.public_metadata_for_event(event)})


class ChallengesView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        event = None
        event_slug = request.query_params.get("event")
        if event_slug:
            event = Event.objects.filter(slug=event_slug).first()
            if event is None or event.state == Event.State.DRAFT:
                raise ApiError("NOT_FOUND", "Event not found.", 404)
        registration = _eligible(request.user, event=event)
        event = registration.event
        if not event_is_playable(event):
            return Response({"available": False, "message": "The challenges will become available when the competition begins.", "challenges": []})
        _, challenges = services.released_challenges_for_user(request.user, event=event)
        return Response(
            {
                "available": True,
                "message": "Challenges are now available.",
                "challenges": [services.competitor_challenge_payload(challenge, request.user) for challenge in challenges],
            }
        )


class ChallengeDetailView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request, pk: int):
        _, challenge = services.get_released_challenge(request.user, pk)
        return Response(services.competitor_challenge_payload(challenge, request.user))


class HintListView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request, pk: int | None = None):
        if pk is None:
            _eligible(request.user)
            return Response({"results": [], "count": 0, "message": "Use a challenge to view its hints."})
        _, challenge = services.get_released_challenge(request.user, pk)
        payload = services.competitor_challenge_payload(challenge, request.user)
        return Response({"results": payload["hints"], "count": len(payload["hints"])})


class HintUnlockView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def post(self, request, pk: int, hint_pk: int):
        hint = services.unlock_hint(request.user, pk, hint_pk, request=request)
        return Response(services.hint_payload(hint, unlocked=True, include_body=True))


class ChallengeAttachmentListView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request, pk: int):
        _, challenge = services.get_released_challenge(request.user, pk)
        payload = services.competitor_challenge_payload(challenge, request.user)
        return Response({"results": payload["attachments"], "count": len(payload["attachments"])})


class AttachmentDownloadView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request, pk: int, attachment_pk: int):
        registration, challenge = services.get_released_challenge(request.user, pk)
        attachment = ChallengeAttachment.objects.filter(pk=attachment_pk, challenge=challenge, removed_at__isnull=True).first()
        if attachment is None or not attachment.file:
            raise ApiError("NOT_FOUND", "Attachment not found.", 404)
        if not event_is_playable(registration.event):
            raise ApiError("ATTACHMENT_UNAVAILABLE", "Attachments are only available while the event is active.", 409)
        try:
            handle = attachment.file.open("rb")
        except OSError:
            raise ApiError("NOT_FOUND", "Attachment not found.", 404)
        return FileResponse(handle, as_attachment=True, filename=attachment.original_name, content_type=attachment.content_type or "application/octet-stream")


class AdminChallengeListCreateView(SecureAPIView):
    def get_permissions(self):
        if self.request.method == "POST":
            return [require_permission(PermissionCode.CHALLENGE_MANAGE)()]
        return [RequiresAnyAdminAccess()]

    def get(self, request):
        qs = Challenge.objects.select_related("event").prefetch_related("attachments", "hints")
        event_id = request.query_params.get("event")
        if event_id:
            if not str(event_id).isdigit():
                raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"event": ["Enter an event id."]}})
            qs = qs.filter(event_id=int(event_id))
        return Response({"results": [services.admin_challenge_payload(c) for c in qs]})

    def post(self, request):
        challenge = services.create_challenge(request.user, request.data, request=request)
        challenge = Challenge.objects.prefetch_related("attachments", "hints").get(pk=challenge.pk)
        return Response(services.admin_challenge_payload(challenge), status=status.HTTP_201_CREATED)


class AdminChallengeDetailView(SecureAPIView):
    def get_permissions(self):
        if self.request.method in ("PATCH", "PUT"):
            return [require_permission(PermissionCode.CHALLENGE_MANAGE)()]
        return [RequiresAnyAdminAccess()]

    def get(self, request, pk: int):
        challenge = Challenge.objects.prefetch_related("attachments", "hints").filter(pk=pk).first()
        if challenge is None:
            raise ApiError("NOT_FOUND", "Challenge not found.", 404)
        return Response(services.admin_challenge_payload(challenge))

    def patch(self, request, pk: int):
        challenge = services.update_challenge(request.user, pk, request.data, request=request)
        challenge = Challenge.objects.prefetch_related("attachments", "hints").get(pk=challenge.pk)
        return Response(services.admin_challenge_payload(challenge))


class AdminChallengeAttachmentView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.CHALLENGE_FILE)]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def post(self, request, pk: int):
        file = request.FILES.get("file")
        attachment = services.add_attachment(request.user, pk, file, request=request)
        return Response({**services.attachment_metadata(attachment), "challenge_id": pk}, status=status.HTTP_201_CREATED)


class AdminChallengeAttachmentDeleteView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.CHALLENGE_FILE)]

    def delete(self, request, pk: int, attachment_pk: int):
        services.remove_attachment(request.user, pk, attachment_pk, request=request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class AdminChallengeFlagView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.CHALLENGE_FLAG)]

    def post(self, request, pk: int):
        challenge = services.set_flag(request.user, pk, request.data.get("flag", ""), reason=request.data.get("reason", ""), request=request)
        return Response({"id": challenge.pk, "flag_configured": True, "message": "Flag saved."})


class AdminHintListCreateView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.HINT_MANAGE)]

    def get(self, request, pk: int):
        challenge = Challenge.objects.filter(pk=pk).first()
        if challenge is None:
            raise ApiError("NOT_FOUND", "Challenge not found.", 404)
        return Response({"results": [{"id": h.pk, "order": h.order, "title": h.title, "body": h.body, "released": h.released, "released_at": h.released_at.isoformat() if h.released_at else None} for h in Hint.objects.filter(challenge=challenge)]})

    def post(self, request, pk: int):
        hint = services.create_hint(request.user, pk, request.data, request=request)
        return Response({"id": hint.pk, "order": hint.order, "title": hint.title, "body": hint.body, "released": hint.released}, status=status.HTTP_201_CREATED)


class AdminHintDetailView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.HINT_MANAGE)]

    def patch(self, request, pk: int, hint_pk: int):
        hint = services.update_hint(request.user, hint_pk, request.data, request=request)
        return Response({"id": hint.pk, "order": hint.order, "title": hint.title, "body": hint.body, "released": hint.released, "released_at": hint.released_at.isoformat() if hint.released_at else None})
