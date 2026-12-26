"""University administration and quota services."""

from django.db import transaction
from django.utils import timezone

from apps.accounts.models import User
from apps.accounts.roles import PermissionCode
from apps.audit import services as audit
from apps.events.models import Event
from apps.universities.models import DEFAULT_ALLOCATION_LIMITS, University, UniversityAllocation
from common.exceptions import ApiError
from common.policy import development_mode


def _require_permission(actor, code: str) -> None:
    if actor is None or not getattr(actor, "is_authenticated", False):
        raise ApiError("NOT_AUTHENTICATED", "Authentication is required.", 401)
    if not actor.is_active or actor.account_status != User.AccountStatus.ACTIVE:
        raise ApiError("ACCOUNT_INACTIVE", "This account is not active.", 403)
    if not actor.has_permission(code):
        raise ApiError("FORBIDDEN", "You do not have permission to perform this action.", 403)
    if not actor.has_confirmed_mfa and not development_mode():
        raise ApiError("MFA_REQUIRED", "Multi-factor authentication is required for administrative access.", 403)


def _validation_error(fields: dict[str, list[str]]) -> ApiError:
    return ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": fields})


def university_payload(university: University) -> dict:
    return {
        "id": university.pk,
        "name": university.name,
        "short_name": university.short_name,
        "type": university.type,
        "is_unlisted": university.is_unlisted,
        "active": university.active,
        "created_at": university.created_at.isoformat(),
        "updated_at": university.updated_at.isoformat(),
    }


def allocation_payload(
    allocation: UniversityAllocation,
    *,
    competitor_released: int = 0,
    guest_released: int = 0,
) -> dict:
    return {
        "id": allocation.pk,
        "event_id": allocation.event_id,
        "university": university_payload(allocation.university),
        "competitor_limit": allocation.competitor_limit,
        "competitor_reserved": allocation.competitor_reserved,
        "competitor_available": allocation.competitor_available,
        "competitor_unlimited": allocation.competitor_limit is None,
        "guest_limit": allocation.guest_limit,
        "guest_reserved": allocation.guest_reserved,
        "guest_available": allocation.guest_available,
        "guest_unlimited": allocation.guest_limit is None,
        "competitor_released": competitor_released,
        "guest_released": guest_released,
    }


def _released_counts(event_id: int, university_id: int) -> tuple[int, int]:
    from apps.registrations.models import Registration

    queryset = Registration.objects.filter(
        event_id=event_id, university_id=university_id, capacity_released=True
    )
    return (
        queryset.filter(audience="COMPETITOR").count(),
        queryset.filter(audience="GUEST").count(),
    )


def ensure_event_allocations(event: Event, *, create_for_all_active: bool = True) -> None:
    if not create_for_all_active:
        return
    existing = set(UniversityAllocation.objects.filter(event=event).values_list("university_id", flat=True))
    for university in University.objects.filter(active=True):
        if university.pk in existing:
            continue
        competitor_limit, guest_limit = DEFAULT_ALLOCATION_LIMITS[university.type]
        UniversityAllocation.objects.get_or_create(
            event=event,
            university=university,
            defaults={"competitor_limit": competitor_limit, "guest_limit": guest_limit},
        )


@transaction.atomic
def create_university(actor, data: dict, *, request=None) -> University:
    _require_permission(actor, PermissionCode.UNIVERSITY_MANAGE)
    name = " ".join((data.get("name") or "").split())
    short_name = "".join((data.get("short_name") or "").split()).upper()
    errors: dict[str, list[str]] = {}
    if not name:
        errors.setdefault("name", []).append("Enter the university name.")
    if not short_name:
        errors.setdefault("short_name", []).append("Enter a short name or code.")
    if errors:
        raise _validation_error(errors)
    if University.objects.filter(short_name__iexact=short_name).exists():
        raise ApiError(
            "DUPLICATE_UNIVERSITY",
            "A university with this short name already exists.",
            409,
            {"fields": {"short_name": ["This short name is already used."]}},
        )
    if University.objects.filter(name__iexact=name).exists():
        raise ApiError(
            "DUPLICATE_UNIVERSITY",
            "A university with this name already exists.",
            409,
            {"fields": {"name": ["This university name is already used."]}},
        )

    university = University.objects.create(
        name=name,
        short_name=short_name,
        type=data.get("type", University.Type.OTHER),
        active=bool(data.get("active", True)),
    )
    for event in Event.objects.filter(
        state__in=[Event.State.DRAFT, Event.State.PUBLISHED, Event.State.REGISTRATION_OPEN]
    ):
        competitor_limit, guest_limit = DEFAULT_ALLOCATION_LIMITS[university.type]
        UniversityAllocation.objects.get_or_create(
            event=event,
            university=university,
            defaults={"competitor_limit": competitor_limit, "guest_limit": guest_limit},
        )
    audit.record(
        actor=actor,
        action_code="university.created",
        target_type="university",
        target_id=university.pk,
        request=request,
        after={"name": university.name, "short_name": university.short_name, "type": university.type, "active": university.active},
    )
    return university


@transaction.atomic
def update_university(actor, university_id: int, data: dict, *, request=None) -> University:
    _require_permission(actor, PermissionCode.UNIVERSITY_MANAGE)
    university = University.objects.select_for_update().filter(pk=university_id).first()
    if university is None:
        raise ApiError("NOT_FOUND", "University not found.", 404)
    before = {
        "name": university.name,
        "short_name": university.short_name,
        "type": university.type,
        "active": university.active,
    }
    errors: dict[str, list[str]] = {}
    if "name" in data:
        name = " ".join((data.get("name") or "").split())
        if not name:
            errors.setdefault("name", []).append("Enter the university name.")
        elif University.objects.filter(name__iexact=name).exclude(pk=university.pk).exists():
            raise ApiError(
                "DUPLICATE_UNIVERSITY",
                "A university with this name already exists.",
                409,
                {"fields": {"name": ["This university name is already used."]}},
            )
        else:
            university.name = name
    if "short_name" in data:
        short_name = "".join((data.get("short_name") or "").split()).upper()
        if not short_name:
            errors.setdefault("short_name", []).append("Enter a short name or code.")
        elif University.objects.filter(short_name__iexact=short_name).exclude(pk=university.pk).exists():
            raise ApiError(
                "DUPLICATE_UNIVERSITY",
                "A university with this short name already exists.",
                409,
                {"fields": {"short_name": ["This short name is already used."]}},
            )
        else:
            university.short_name = short_name
    if "type" in data and data.get("type"):
        university.type = data["type"]
    if "active" in data:
        new_active = bool(data["active"])
        if university.active and not new_active:
            for allocation in UniversityAllocation.objects.filter(university=university).select_related("event"):
                if allocation.competitor_reserved > 0 or allocation.guest_reserved > 0:
                    raise ApiError(
                        "UNIVERSITY_HAS_RESERVATIONS",
                        "This university still has active slot reservations and cannot be deactivated.",
                        409,
                        {"event_id": allocation.event_id},
                    )
        university.active = new_active
    if errors:
        raise _validation_error(errors)
    university.save()
    audit.record(
        actor=actor,
        action_code="university.updated",
        target_type="university",
        target_id=university.pk,
        request=request,
        before=before,
        after={"name": university.name, "short_name": university.short_name, "type": university.type, "active": university.active},
    )
    return university


def list_allocations_for_event(event: Event) -> list[UniversityAllocation]:
    if event.state in (Event.State.DRAFT, Event.State.PUBLISHED, Event.State.REGISTRATION_OPEN):
        ensure_event_allocations(event)
    return list(
        UniversityAllocation.objects.filter(event=event)
        .select_related("university")
        .order_by("university__name")
    )


def allocations_payload_for_event(event: Event) -> list[dict]:
    payload = []
    for allocation in list_allocations_for_event(event):
        competitor_released, guest_released = _released_counts(event.pk, allocation.university_id)
        payload.append(
            allocation_payload(
                allocation,
                competitor_released=competitor_released,
                guest_released=guest_released,
            )
        )
    return payload


@transaction.atomic
def update_allocation(
    actor,
    event_id: int,
    university_id: int,
    data: dict,
    *,
    request=None,
    force: bool = False,
    reason: str = "",
) -> tuple[UniversityAllocation, int, int]:
    _require_permission(actor, PermissionCode.ALLOCATION_MANAGE)
    event = Event.objects.select_for_update().filter(pk=event_id).first()
    if event is None:
        raise ApiError("NOT_FOUND", "Event not found.", 404)
    if event.state in (Event.State.ACTIVE, Event.State.FROZEN, Event.State.COMPLETED, Event.State.ARCHIVED):
        raise ApiError("EVENT_STATE_CONFLICT", "Quotas cannot be changed for this event state.", 409, {"state": event.state})
    university = University.objects.filter(pk=university_id).first()
    if university is None:
        raise ApiError("NOT_FOUND", "University not found.", 404)
    allocation = (
        UniversityAllocation.objects.select_for_update()
        .select_related("university", "event")
        .filter(event=event, university=university)
        .first()
    )
    if allocation is None:
        competitor_limit, guest_limit = DEFAULT_ALLOCATION_LIMITS[university.type]
        allocation = UniversityAllocation.objects.create(
            event=event,
            university=university,
            competitor_limit=competitor_limit,
            guest_limit=guest_limit,
        )
    if "competitor_limit" not in data and "guest_limit" not in data:
        raise _validation_error({"non_field_errors": ["Provide competitor_limit or guest_limit."]})

    before = {
        "competitor_limit": allocation.competitor_limit,
        "guest_limit": allocation.guest_limit,
        "competitor_reserved": allocation.competitor_reserved,
        "guest_reserved": allocation.guest_reserved,
    }
    reason = (reason or "").strip()
    for field, reserved_field, label in (
        ("competitor_limit", "competitor_reserved", "competitor"),
        ("guest_limit", "guest_reserved", "guest"),
    ):
        if field not in data:
            continue
        new_limit = data[field]
        reserved = getattr(allocation, reserved_field)
        if new_limit is not None and new_limit < reserved:
            if not force:
                raise ApiError(
                    "ALLOCATION_BELOW_RESERVED",
                    f"The {label} limit cannot be lower than the reserved count.",
                    409,
                    {"field": field, "limit": new_limit, "reserved": reserved, "university_id": university.pk},
                )
            if not reason:
                raise _validation_error(
                    {"reason": ["A reason is required when lowering a limit below reserved slots."]}
                )
        setattr(allocation, field, new_limit)
    allocation.save()
    audit.record(
        actor=actor,
        action_code="allocation.updated",
        target_type="allocation",
        target_id=allocation.pk,
        event_id=event.pk,
        reason=reason,
        request=request,
        before=before,
        after={
            "competitor_limit": allocation.competitor_limit,
            "guest_limit": allocation.guest_limit,
            "competitor_reserved": allocation.competitor_reserved,
            "guest_reserved": allocation.guest_reserved,
        },
    )
    competitor_released, guest_released = _released_counts(event.pk, university.pk)
    return allocation, competitor_released, guest_released


def university_statistics(university: University) -> dict:
    from apps.registrations.models import Registration, RegistrationStatus

    allocations = (
        UniversityAllocation.objects.filter(university=university)
        .select_related("event")
        .order_by("-event__starts_at", "-event_id")
    )
    events_payload = []
    for allocation in allocations:
        registrations = Registration.objects.filter(event=allocation.event, university=university)
        events_payload.append(
            {
                "event": {
                    "id": allocation.event_id,
                    "name": allocation.event.name,
                    "slug": allocation.event.slug,
                    "state": allocation.event.state,
                },
                "competitor_limit": allocation.competitor_limit,
                "competitor_reserved": allocation.competitor_reserved,
                "competitor_available": allocation.competitor_available,
                "guest_limit": allocation.guest_limit,
                "guest_reserved": allocation.guest_reserved,
                "guest_available": allocation.guest_available,
                "applications": registrations.count(),
                "approved": registrations.filter(status=RegistrationStatus.APPROVED).count(),
                "pending_reviews": registrations.filter(
                    status__in=[RegistrationStatus.SLOT_RESERVED, RegistrationStatus.UNDER_REVIEW]
                ).count(),
                "rejected": registrations.filter(status=RegistrationStatus.REJECTED).count(),
                "cancelled": registrations.filter(status=RegistrationStatus.CANCELLED).count(),
                "expired": registrations.filter(status=RegistrationStatus.EXPIRED).count(),
                "released": registrations.filter(capacity_released=True).count(),
            }
        )
    all_registrations = Registration.objects.filter(university=university)
    return {
        "university": university_payload(university),
        "totals": {
            "events": len(events_payload),
            "applications": all_registrations.count(),
            "approved": all_registrations.filter(status=RegistrationStatus.APPROVED).count(),
            "pending_reviews": all_registrations.filter(
                status__in=[RegistrationStatus.SLOT_RESERVED, RegistrationStatus.UNDER_REVIEW]
            ).count(),
        },
        "events": events_payload,
    }
