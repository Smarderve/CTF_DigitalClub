from django.http import FileResponse
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework import status
from rest_framework.throttling import ScopedRateThrottle

from apps.accounts.roles import PermissionCode
from apps.audit.models import AuditLog
from apps.challenges import services
from apps.challenges import timers as timer_services
from apps.challenges.categories import CATEGORY_DEFINITIONS, normalize_category_reference
from apps.challenges.models import Challenge, ChallengeAttachment, Hint
from apps.events.models import Event
from apps.registrations.participant import participant_role
from common.exceptions import ApiError
from common.policy import (
    challenge_access_registrations,
    challenges_available,
    ensure_participant_access,
)
from common.permissions import RequiresAnyAdminAccess, SessionAccount, SecureAPIView, require_permission


def _eligible(user, event=None):
    """Resolve the registration that authorises challenge participation.

    A completed competitor registration is enough; approval is not a
    prerequisite. Guests and decided-against registrations stay excluded.
    """
    if participant_role(user) != "CHALLENGER":
        raise ApiError("FORBIDDEN", "This area is only available to challengers.", 403)
    ensure_participant_access(user, event=event)
    registration = (
        challenge_access_registrations(user, event=event)
        .order_by("-submitted_at", "-id")
        .first()
    )
    if registration is None:
        if event is not None:
            raise ApiError(
                "FORBIDDEN",
                "You need an active challenger registration for this competition to access challenges.",
                403,
            )
        raise ApiError(
            "FORBIDDEN",
            "You need an active challenger registration to access challenges.",
            403,
        )
    return registration


class PublicChallengeMetadataView(SecureAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "public_metadata"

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
        if not challenges_available(event):
            return Response(
                {
                    "available": False,
                    "message": "Challenges are not available for this event.",
                    "total": 0,
                    "count": 0,
                    "page": 1,
                    "page_size": 100,
                    "pages": 1,
                    "summary": {"total": 0, "solved": 0, "unsolved": 0},
                    "challenges": [],
                }
            )
        challenges = services.released_challenge_queryset(event)
        filtered = services.filtered_released_challenges(
            challenges, user=request.user, params=request.query_params
        )
        summary = services.challenge_list_summary(filtered, user=request.user)
        try:
            page_size = int(request.query_params.get("page_size", 100))
        except (TypeError, ValueError):
            page_size = 100
        try:
            page = int(request.query_params.get("page", 1))
        except (TypeError, ValueError):
            page = 1
        page_size = min(max(page_size, 1), 100)
        page = max(page, 1)
        count = len(filtered)
        pages = max(1, (count + page_size - 1) // page_size)
        start = (page - 1) * page_size
        page_items = filtered[start:start + page_size]
        return Response(
            {
                "available": True,
                "message": "Challenges are now available.",
                "total": count,
                "count": count,
                "page": page,
                "page_size": page_size,
                "pages": pages,
                "summary": summary,
                "challenges": [services.competitor_challenge_payload(challenge, request.user) for challenge in page_items],
            }
        )


class ChallengeCategoryListView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        event = None
        event_slug = request.query_params.get("event")
        if event_slug:
            event = Event.objects.filter(slug=event_slug).first()
            if event is None or event.state == Event.State.DRAFT:
                raise ApiError("NOT_FOUND", "Event not found.", 404)
        registration = _eligible(request.user, event=event)
        _, challenges = services.released_challenges_for_user(request.user, event=registration.event)
        return Response({"results": services.challenge_categories_payload(challenges, request.user)})


class ChallengeTimerView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request, pk: int):
        _, challenge = services.get_released_challenge(request.user, pk)
        return Response(timer_services.get_timer_payload(request.user, challenge))

    def post(self, request, pk: int):
        _, challenge = services.get_released_challenge(request.user, pk)
        payload = timer_services.timer_action(
            request.user, challenge, str(request.data.get("action", "")), request=request
        )
        return Response(payload)


class ChallengeDetailView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request, pk: int):
        _, challenge = services.get_released_challenge(request.user, pk)
        return Response(services.competitor_challenge_payload(challenge, request.user))


class ChallengeStartView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def post(self, request, pk: int):
        _, challenge = services.get_released_challenge(request.user, pk)
        payload = services.start_challenge_attempt(request.user, challenge, request=request)
        return Response(payload)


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
        services._require_active_attempt(user=request.user, challenge=challenge, request=request)
        payload = services.competitor_challenge_payload(challenge, request.user)
        return Response({"results": payload["attachments"], "count": len(payload["attachments"])})


class AttachmentDownloadView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request, pk: int, attachment_pk: int):
        registration, challenge = services.get_released_challenge(request.user, pk)
        services._require_active_attempt(user=request.user, challenge=challenge, request=request)
        attachment = ChallengeAttachment.objects.filter(pk=attachment_pk, challenge=challenge, removed_at__isnull=True).first()
        if attachment is None or not attachment.file:
            raise ApiError("NOT_FOUND", "Attachment not found.", 404)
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
        qs = Challenge.objects.select_related("event", "first_blood_user", "category", "blocked_by", "replaces").prefetch_related(
            "attachments", "hints"
        )
        event_id = request.query_params.get("event")
        if event_id:
            if not str(event_id).isdigit():
                raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"event": ["Enter an event id."]}})
            qs = qs.filter(event_id=int(event_id))
        category_ref = request.query_params.get("category")
        if category_ref not in (None, "", "ALL", "all"):
            category_item = normalize_category_reference(category_ref)
            if category_item is None:
                raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"category": ["Unknown challenge category."]}})
            qs = qs.filter(category__slug=category_item["slug"])
        state = (request.query_params.get("state") or "").strip().upper()
        if state and state != "ALL":
            if state not in Challenge.State.values:
                raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"state": ["Unknown challenge state."]}})
            qs = qs.filter(state=state)
        difficulty = (request.query_params.get("difficulty") or "").strip().upper()
        if difficulty and difficulty != "ALL":
            if difficulty not in Challenge.Difficulty.values:
                raise ApiError(
                    "VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"difficulty": ["Unknown difficulty."]}}
                )
            qs = qs.filter(difficulty=difficulty)
        search = (request.query_params.get("search") or request.query_params.get("q") or "").strip()
        if search:
            from django.db.models import Q

            qs = qs.filter(
                Q(title__icontains=search)
                | Q(slug__icontains=search)
                | Q(category__name__icontains=search)
                | Q(category__slug__icontains=search)
            )
        qs = qs.order_by("category__order", "category__name", "order", "id")
        return Response({"results": [services.admin_challenge_payload(c) for c in qs]})

    def post(self, request):
        challenge = services.create_challenge(request.user, request.data, request=request)
        challenge = Challenge.objects.select_related("event", "category").prefetch_related("attachments", "hints").get(pk=challenge.pk)
        return Response(services.admin_challenge_payload(challenge), status=status.HTTP_201_CREATED)


class AdminChallengeDetailView(SecureAPIView):
    def get_permissions(self):
        if self.request.method in ("PATCH", "PUT"):
            return [require_permission(PermissionCode.CHALLENGE_MANAGE)()]
        return [RequiresAnyAdminAccess()]

    def get(self, request, pk: int):
        challenge = (
            Challenge.objects.select_related("event", "first_blood_user", "category")
            .prefetch_related("attachments", "hints")
            .filter(pk=pk)
            .first()
        )
        if challenge is None:
            raise ApiError("NOT_FOUND", "Challenge not found.", 404)
        return Response(services.admin_challenge_payload(challenge))

    def patch(self, request, pk: int):
        challenge = services.update_challenge(request.user, pk, request.data, request=request)
        challenge = Challenge.objects.select_related("event", "category").prefetch_related("attachments", "hints").get(pk=challenge.pk)
        return Response(services.admin_challenge_payload(challenge))


class AdminChallengeBulkPublishView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.CHALLENGE_MANAGE)]

    def post(self, request):
        challenges = services.bulk_publish_challenges(request.user, request.data, request=request)
        refreshed = Challenge.objects.select_related("event", "first_blood_user", "category").prefetch_related("attachments", "hints").filter(
            pk__in=[item.pk for item in challenges]
        )
        return Response({"results": [services.admin_challenge_payload(item) for item in refreshed]})


class AdminChallengeLockView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.CHALLENGE_MANAGE)]

    def post(self, request, pk: int):
        challenge = services.lock_challenge(request.user, pk, request=request)
        challenge = Challenge.objects.select_related("event", "first_blood_user", "category").prefetch_related("attachments", "hints").get(pk=challenge.pk)
        return Response(services.admin_challenge_payload(challenge))


def _admin_challenge_payload_by_id(pk):
    challenge = (
        Challenge.objects.select_related("event", "first_blood_user", "category", "blocked_by", "replaces")
        .prefetch_related("attachments", "hints")
        .get(pk=pk)
    )
    return services.admin_challenge_payload(challenge)


class AdminChallengeBlockView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.CHALLENGE_MANAGE)]

    def post(self, request, pk: int):
        challenge = services.block_challenge(request.user, pk, request.data.get("reason", ""), request=request)
        return Response(_admin_challenge_payload_by_id(challenge.pk))


class AdminChallengeUnblockView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.CHALLENGE_MANAGE)]

    def post(self, request, pk: int):
        challenge = services.unblock_challenge(request.user, pk, request=request)
        return Response(_admin_challenge_payload_by_id(challenge.pk))


class AdminChallengeRepairView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.CHALLENGE_MANAGE)]

    def post(self, request, pk: int):
        challenge = services.repair_challenge(request.user, pk, request.data, request=request)
        return Response(_admin_challenge_payload_by_id(challenge.pk))


class AdminChallengeReplaceView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.CHALLENGE_MANAGE)]

    def post(self, request, pk: int):
        result = services.replace_challenge(request.user, pk, request.data, request=request)
        result["challenge"] = _admin_challenge_payload_by_id(result["challenge"].pk)
        return Response(result)


class AdminChallengeHistoryView(SecureAPIView):
    permission_classes = [RequiresAnyAdminAccess]

    def get(self, request):
        params = request.query_params
        filter_key = (params.get("filter") or "ALL").strip().upper()
        if filter_key not in services.CHALLENGE_HISTORY_FILTERS:
            raise ApiError(
                "VALIDATION_ERROR",
                "Some fields are invalid.",
                400,
                {"fields": {"filter": ["Unknown challenge history filter."]}},
            )
        qs = (
            AuditLog.objects.filter(action_code__startswith="challenge.")
            .select_related("actor")
            .order_by("-created_at", "-id")
        )
        codes = services.CHALLENGE_HISTORY_FILTERS[filter_key]
        if codes:
            qs = qs.filter(action_code__in=codes)
        event_id = params.get("event")
        if event_id:
            if not str(event_id).isdigit():
                raise ApiError(
                    "VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"event": ["Enter an event id."]}}
                )
            qs = qs.filter(event_id=int(event_id))
        challenge_id = params.get("challenge")
        if challenge_id:
            if not str(challenge_id).isdigit():
                raise ApiError(
                    "VALIDATION_ERROR",
                    "Some fields are invalid.",
                    400,
                    {"fields": {"challenge": ["Enter a challenge id."]}},
                )
            cid = int(challenge_id)
            from django.db.models import Q

            qs = qs.filter(Q(target_type="challenge", target_id=str(cid)) | Q(after_state__challenge_id=cid))
        search = (params.get("search") or params.get("q") or "").strip().lower()
        entries = list(qs[:500])
        challenge_ids = set()
        for entry in entries:
            after = entry.after_state or {}
            if entry.target_type == "challenge" and str(entry.target_id).isdigit():
                challenge_ids.add(int(entry.target_id))
            elif after.get("challenge_id"):
                try:
                    challenge_ids.add(int(after["challenge_id"]))
                except (TypeError, ValueError):
                    pass
        titles = dict(
            Challenge.objects.filter(pk__in=challenge_ids).values_list("id", "title")
        )
        results = [services.challenge_history_payload(entry, titles=titles) for entry in entries]
        if search:
            results = [
                item
                for item in results
                if search in (item["challenge_title"] or "").lower()
                or search in (item["action_label"] or "").lower()
                or search in (item["action_code"] or "").lower()
                or search in (item["reason"] or "").lower()
                or search in ((item["actor"] or {}).get("username") or "").lower()
            ]
        return Response(
            {
                "results": results,
                "count": len(results),
                "filter": filter_key,
                "filters": [
                    {"key": key, "label": services.CHALLENGE_HISTORY_LABELS[key]}
                    for key in services.CHALLENGE_HISTORY_FILTERS
                ],
                "block_reasons": [
                    {"key": key, "label": label} for key, label in services.BLOCK_REASONS.items()
                ],
            }
        )


class AdminChallengeCategoriesView(SecureAPIView):
    permission_classes = [RequiresAnyAdminAccess]

    def get(self, request):
        return Response({"results": CATEGORY_DEFINITIONS})


class AdminChallengeActivityView(SecureAPIView):
    permission_classes = [RequiresAnyAdminAccess]

    def get(self, request, pk: int):
        from django.db.models import Count

        from apps.accounts.services import avatar_url_for, avatar_variant_for
        from apps.submissions.models import Solve, Submission

        challenge = Challenge.objects.select_related("event", "first_blood_user", "category").filter(pk=pk).first()
        if challenge is None:
            raise ApiError("NOT_FOUND", "Challenge not found.", 404)
        solves = (
            Solve.objects.filter(challenge=challenge)
            .select_related("user", "user__university", "registration__university")
            .order_by("solved_at", "id")
        )
        result_counts = {
            row["result"]: row["count"]
            for row in Submission.objects.filter(challenge=challenge).values("result").annotate(count=Count("id"))
        }
        recent = (
            Submission.objects.filter(challenge=challenge)
            .select_related("user")
            .order_by("-created_at", "-id")[:20]
        )
        return Response(
            {
                "challenge": {
                    "id": challenge.pk,
                    "title": challenge.title,
                    "category": challenge.category.name,
                    "category_slug": challenge.category.slug,
                },
                "solve_count": challenge.solve_count,
                "first_blood": (
                    {
                        "username": challenge.first_blood_user.username if challenge.first_blood_user_id else None,
                        "avatar_url": avatar_url_for(challenge.first_blood_user) if challenge.first_blood_user_id else None,
                        "avatar_variant": avatar_variant_for(challenge.first_blood_user) if challenge.first_blood_user_id else None,
                        "at": challenge.first_blood_at.isoformat() if challenge.first_blood_at else None,
                    }
                ),
                "submission_counts": {
                    "total": sum(result_counts.values()),
                    "correct": result_counts.get("CORRECT", 0),
                    "incorrect": result_counts.get("INCORRECT", 0),
                    "duplicate": result_counts.get("DUPLICATE", 0),
                },
                "solvers": [
                    {
                        "username": solve.user.username,
                        "avatar_url": avatar_url_for(solve.user),
                        "avatar_variant": avatar_variant_for(solve.user),
                        "university": (
                            solve.user.university.short_name
                            if solve.user.university_id and solve.user.university
                            else (solve.registration.university.short_name if solve.registration_id and solve.registration else None)
                        ),
                        "points": solve.awarded_points,
                        "solved_at": solve.solved_at.isoformat(),
                        "time_spent_seconds": solve.time_spent_seconds,
                        "first_blood": solve.is_first_blood,
                    }
                    for solve in solves
                ],
                "recent_submissions": [
                    {
                        "id": item.pk,
                        "username": item.user.username,
                        "avatar_url": avatar_url_for(item.user),
                        "avatar_variant": avatar_variant_for(item.user),
                        "result": item.result,
                        "points_awarded": item.points_awarded,
                        "created_at": item.created_at.isoformat(),
                    }
                    for item in recent
                ],
            }
        )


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
