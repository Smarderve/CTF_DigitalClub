from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from apps.accounts.roles import PermissionCode
from apps.events.models import Event
from apps.universities import services
from apps.universities.models import University
from apps.universities.serializers import AllocationUpdateSerializer, UniversityPatchSerializer, UniversityWriteSerializer
from common.exceptions import ApiError
from common.permissions import RequiresAnyAdminAccess, SecureAPIView, require_permission


class UniversityListView(SecureAPIView):
    permission_classes = [AllowAny]

    def get(self, request):
        universities = University.objects.filter(active=True).order_by("name")
        return Response(
            {
                "results": [
                    {
                        "id": university.pk,
                        "name": university.name,
                        "short_name": university.short_name,
                        "type": university.type,
                        "is_unlisted": university.is_unlisted,
                    }
                    for university in universities
                ]
            }
        )


class AdminUniversityListCreateView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.UNIVERSITY_MANAGE)]

    def get(self, request):
        universities = University.objects.order_by("name")
        return Response({"results": [services.university_payload(university) for university in universities]})

    def post(self, request):
        serializer = UniversityWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        university = services.create_university(request.user, dict(serializer.validated_data), request=request)
        return Response(services.university_payload(university), status=201)


class AdminUniversityDetailView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.UNIVERSITY_MANAGE)]

    def get(self, request, pk: int):
        university = University.objects.filter(pk=pk).first()
        if university is None:
            raise ApiError("NOT_FOUND", "University not found.", 404)
        return Response(services.university_payload(university))

    def patch(self, request, pk: int):
        serializer = UniversityPatchSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        university = services.update_university(request.user, pk, dict(serializer.validated_data), request=request)
        return Response(services.university_payload(university))


class AdminUniversityStatisticsView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.UNIVERSITY_MANAGE)]

    def get(self, request, pk: int):
        university = University.objects.filter(pk=pk).first()
        if university is None:
            raise ApiError("NOT_FOUND", "University not found.", 404)
        return Response(services.university_statistics(university))


class AdminEventAllocationListView(SecureAPIView):
    permission_classes = [RequiresAnyAdminAccess]

    def get(self, request, event_id: int):
        event = Event.objects.filter(pk=event_id).first()
        if event is None:
            raise ApiError("NOT_FOUND", "Event not found.", 404)
        return Response({"results": services.allocations_payload_for_event(event)})


class AdminEventAllocationUpdateView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.ALLOCATION_MANAGE)]

    def patch(self, request, event_id: int, university_id: int):
        serializer = AllocationUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        force = bool(data.pop("force", False))
        reason = data.pop("reason", "")
        allocation, competitor_released, guest_released = services.update_allocation(
            request.user,
            event_id,
            university_id,
            data,
            request=request,
            force=force,
            reason=reason,
        )
        return Response(
            services.allocation_payload(
                allocation,
                competitor_released=competitor_released,
                guest_released=guest_released,
            )
        )


class AdminUniversityAllocationsView(SecureAPIView):
    permission_classes = [require_permission(PermissionCode.ALLOCATION_MANAGE)]

    def get(self, request, pk: int):
        event_param = request.query_params.get("event")
        allocations = services.UniversityAllocation.objects.filter(university_id=pk).select_related("university", "event")
        if event_param:
            allocations = allocations.filter(event_id=event_param)
        results = []
        for allocation in allocations:
            competitor_released, guest_released = services._released_counts(allocation.event_id, allocation.university_id)
            results.append(
                services.allocation_payload(
                    allocation,
                    competitor_released=competitor_released,
                    guest_released=guest_released,
                )
            )
        return Response({"results": results})

    def patch(self, request, pk: int):
        payload = request.data if isinstance(request.data, dict) else {}
        event_id = payload.get("event_id") or payload.get("event")
        if not event_id:
            raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"event_id": ["This field is required."]}})
        allocation_data = {key: value for key, value in payload.items() if key not in ("event_id", "event")}
        serializer = AllocationUpdateSerializer(data=allocation_data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        force = bool(data.pop("force", False))
        reason = data.pop("reason", "")
        allocation, competitor_released, guest_released = services.update_allocation(
            request.user,
            int(event_id),
            pk,
            data,
            request=request,
            force=force,
            reason=reason,
        )
        return Response(
            services.allocation_payload(
                allocation,
                competitor_released=competitor_released,
                guest_released=guest_released,
            )
        )
