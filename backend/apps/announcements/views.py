from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework import status

from apps.accounts.roles import PermissionCode
from apps.announcements import services
from apps.announcements.models import Announcement
from apps.events.models import Event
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
        item = Announcement.objects.select_related("event").filter(pk=pk, status=Announcement.Status.PUBLISHED, audience=Announcement.Audience.PUBLIC).first()
        if item is None or item.event.state == Event.State.DRAFT:
            raise ApiError("NOT_FOUND", "Announcement not found.", 404)
        return Response(services.announcement_payload(item))


class ParticipantAnnouncementsView(SecureAPIView):
    permission_classes = [IsAuthenticated, SessionAccount]

    def get(self, request):
        qs = Announcement.objects.filter(status=Announcement.Status.PUBLISHED).select_related("event")
        slug = request.query_params.get("event")
        if slug:
            qs = qs.filter(event__slug=slug)
        items = [item for item in qs if item in services.visible_announcements(item.event, request.user)]
        return Response({"results": [services.announcement_payload(item) for item in items]})


class AdminAnnouncementListCreateView(SecureAPIView):
    def get_permissions(self):
        if self.request.method == "POST":
            return [require_permission(PermissionCode.ANNOUNCEMENT_PUBLISH)()]
        return [RequiresAnyAdminAccess()]

    def get(self, request):
        qs = Announcement.objects.select_related("event", "author").prefetch_related("revisions")
        event_id = request.query_params.get("event")
        if event_id:
            qs = qs.filter(event_id=event_id) if str(event_id).isdigit() else qs.filter(event__slug=event_id)
        return Response({"results": [services.announcement_payload(item, admin=True) for item in qs]})

    def post(self, request):
        item = services.create_announcement(request.user, request.data, request=request)
        item = Announcement.objects.select_related("event", "author").prefetch_related("revisions").get(pk=item.pk)
        return Response(services.announcement_payload(item, admin=True), status=status.HTTP_201_CREATED)


class AdminAnnouncementDetailView(SecureAPIView):
    def get_permissions(self):
        if self.request.method in ("PATCH", "PUT"):
            return [require_permission(PermissionCode.ANNOUNCEMENT_PUBLISH)()]
        return [RequiresAnyAdminAccess()]

    def get(self, request, pk: int):
        item = Announcement.objects.select_related("event", "author").prefetch_related("revisions").filter(pk=pk).first()
        if item is None:
            raise ApiError("NOT_FOUND", "Announcement not found.", 404)
        return Response(services.announcement_payload(item, admin=True))

    def patch(self, request, pk: int):
        item = services.update_announcement(request.user, pk, request.data, request=request)
        item = Announcement.objects.select_related("event", "author").prefetch_related("revisions").get(pk=item.pk)
        return Response(services.announcement_payload(item, admin=True))


class AdminAnnouncementPublishView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.ANNOUNCEMENT_PUBLISH)]

    def post(self, request, pk: int):
        item = services.publish_announcement(request.user, pk, request=request)
        item = Announcement.objects.select_related("event", "author").prefetch_related("revisions").get(pk=item.pk)
        return Response(services.announcement_payload(item, admin=True))
