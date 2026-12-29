from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework import status

from apps.accounts.models import User
from apps.accounts.roles import PermissionCode
from apps.announcements import services
from apps.announcements.models import Announcement
from apps.events.models import Event
from apps.registrations.models import Registration, RegistrationStatus
from common.exceptions import ApiError
from common.permissions import RequiresAnyAdminAccess, SessionAccount, SecureAPIView, require_permission


class PublicEventAnnouncementsView(SecureAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request, slug: str):
        event = Event.objects.filter(slug=slug).first()
        if event is None or event.state == Event.State.DRAFT:
            raise ApiError("NOT_FOUND", "Event not found.", 404)
        items = services.visible_announcements(event, None)
        return Response({"results": [services.announcement_payload(item) for item in items]})


class PublicAnnouncementDetailView(SecureAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request, pk: int):
        item = Announcement.objects.select_related("event").filter(
            pk=pk,
            status=Announcement.Status.PUBLISHED,
            source=Announcement.Source.ADMIN,
            audience=Announcement.Audience.PUBLIC,
            target_type=Announcement.TargetType.ALL,
        ).first()
        if item is None or item.event.state == Event.State.DRAFT:
            raise ApiError("NOT_FOUND", "Announcement not found.", 404)
        return Response(services.announcement_payload(item))


class ParticipantAnnouncementsView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        qs = (
            Announcement.objects.filter(
                status=Announcement.Status.PUBLISHED,
                source=Announcement.Source.ADMIN,
            )
            .select_related("event")
            .distinct()
        )
        slug = request.query_params.get("event")
        if slug:
            qs = qs.filter(event__slug=slug)
        items = []
        seen = set()
        for item in qs:
            if item.pk in seen:
                continue
            if item in services.visible_announcements(item.event, request.user):
                seen.add(item.pk)
                items.append(item)
        return Response({"results": [services.announcement_payload(item) for item in items]})


class AdminAnnouncementListCreateView(SecureAPIView):
    def get_permissions(self):
        if self.request.method == "POST":
            return [require_permission(PermissionCode.ANNOUNCEMENT_PUBLISH)()]
        return [RequiresAnyAdminAccess()]

    def get(self, request):
        qs = (
            Announcement.objects.select_related("event", "author", "target_university")
            .prefetch_related("revisions", "target_users", "deliveries")
        )
        event_id = request.query_params.get("event")
        if event_id:
            qs = qs.filter(event_id=event_id) if str(event_id).isdigit() else qs.filter(event__slug=event_id)
        return Response(
            {
                "results": [services.announcement_payload(item, admin=True) for item in qs],
                "analytics": services.admin_analytics(),
            }
        )

    def post(self, request):
        item = services.create_announcement(request.user, request.data, request=request)
        item = (
            Announcement.objects.select_related("event", "author", "target_university")
            .prefetch_related("revisions", "target_users", "deliveries")
            .get(pk=item.pk)
        )
        return Response(services.announcement_payload(item, admin=True), status=status.HTTP_201_CREATED)


class AdminAnnouncementPreviewView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.ANNOUNCEMENT_PUBLISH)]

    def post(self, request):
        return Response(services.preview_announcement(request.user, request.data))


class AdminAnnouncementRecipientsView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.ANNOUNCEMENT_PUBLISH)]

    def get(self, request):
        event_id = request.query_params.get("event_id") or request.query_params.get("event")
        qs = Registration.objects.filter(status=RegistrationStatus.APPROVED).select_related("user", "university", "event")
        if event_id and str(event_id).isdigit():
            qs = qs.filter(event_id=int(event_id))
        rows = []
        seen = set()
        for registration in qs.order_by("user__username", "id"):
            if registration.user_id in seen or not registration.user.is_active:
                continue
            seen.add(registration.user_id)
            rows.append(
                {
                    "id": registration.user_id,
                    "username": registration.user.username,
                    "full_name": registration.user.full_name,
                    "email": registration.user.email,
                    "audience": registration.audience,
                    "account_category": registration.user.account_category,
                    "university": (
                        {
                            "id": registration.university_id,
                            "name": registration.university.name,
                            "short_name": registration.university.short_name,
                        }
                        if registration.university_id
                        else None
                    ),
                }
            )
        return Response({"results": rows, "count": len(rows)})


class AdminAnnouncementDetailView(SecureAPIView):
    def get_permissions(self):
        if self.request.method in ("PATCH", "PUT"):
            return [require_permission(PermissionCode.ANNOUNCEMENT_PUBLISH)()]
        return [RequiresAnyAdminAccess()]

    def get(self, request, pk: int):
        item = (
            Announcement.objects.select_related("event", "author", "target_university")
            .prefetch_related("revisions", "target_users", "deliveries")
            .filter(pk=pk)
            .first()
        )
        if item is None:
            raise ApiError("NOT_FOUND", "Announcement not found.", 404)
        return Response(services.announcement_payload(item, admin=True))

    def patch(self, request, pk: int):
        item = services.update_announcement(request.user, pk, request.data, request=request)
        item = (
            Announcement.objects.select_related("event", "author", "target_university")
            .prefetch_related("revisions", "target_users", "deliveries")
            .get(pk=item.pk)
        )
        return Response(services.announcement_payload(item, admin=True))


class AdminAnnouncementPublishView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.ANNOUNCEMENT_PUBLISH)]

    def post(self, request, pk: int):
        item = services.publish_announcement(request.user, pk, request=request)
        item = (
            Announcement.objects.select_related("event", "author", "target_university")
            .prefetch_related("revisions", "target_users", "deliveries")
            .get(pk=item.pk)
        )
        return Response(services.announcement_payload(item, admin=True))
