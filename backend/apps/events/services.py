"""Event configuration and lifecycle rules."""

from django.db import transaction
from django.utils import timezone
from django.utils.text import slugify

from apps.accounts.models import User
from apps.accounts.roles import PermissionCode
from apps.audit import services as audit
from apps.audit.models import AuditLog
from apps.events.models import Event
from apps.universities.models import DEFAULT_ALLOCATION_LIMITS, UniversityAllocation
from common.exceptions import ApiError
from common.policy import development_mode

VALID_TRANSITIONS = {
    Event.State.DRAFT: {Event.State.PUBLISHED},
    Event.State.PUBLISHED: {Event.State.DRAFT, Event.State.REGISTRATION_OPEN},
    Event.State.REGISTRATION_OPEN: {Event.State.REGISTRATION_CLOSED},
    Event.State.REGISTRATION_CLOSED: {Event.State.REGISTRATION_OPEN, Event.State.ACTIVE},
    Event.State.ACTIVE: {Event.State.FROZEN, Event.State.COMPLETED},
    Event.State.FROZEN: {Event.State.ACTIVE, Event.State.COMPLETED},
    Event.State.COMPLETED: {Event.State.ARCHIVED},
    Event.State.ARCHIVED: set(),
}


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


def validate_event_dates(data: dict, *, require_all: bool = False) -> dict[str, list[str]]:
    errors: dict[str, list[str]] = {}
    opens = data.get("registration_opens_at")
    closes = data.get("registration_closes_at")
    starts = data.get("starts_at")
    ends = data.get("ends_at")

    if require_all:
        # A closing date is optional: when it is empty, registration stays open
        # until an authorised administrator closes it.
        for key, value in (
            ("registration_opens_at", opens),
            ("starts_at", starts),
            ("ends_at", ends),
        ):
            if value is None:
                errors[key] = ["This date is required before publishing the event."]

    if opens and closes and opens >= closes:
        errors.setdefault("registration_closes_at", []).append("Registration must close after it opens.")
    if closes and starts and closes > starts:
        errors.setdefault("registration_closes_at", []).append("Registration must close on or before the event start.")
    if opens and starts and opens >= starts:
        errors.setdefault("starts_at", []).append("The event must start after registration opens.")
    if starts and ends and starts >= ends:
        errors.setdefault("ends_at", []).append("The event must end after it starts.")
    return errors


def _normalize_slug(value: str, name: str) -> str:
    slug = slugify(value or name)[:80]
    if not slug:
        raise _validation_error({"slug": ["Enter a valid event slug."]})
    return slug


def _unique_slug(slug: str, exclude_pk: int | None = None) -> str:
    base = slug[:74]
    candidate = base
    counter = 2
    queryset = Event.objects.all()
    if exclude_pk:
        queryset = queryset.exclude(pk=exclude_pk)
    while queryset.filter(slug=candidate).exists():
        candidate = f"{base}-{counter}"[:80]
        counter += 1
    return candidate


def ensure_event_allocations(event: Event) -> None:
    """Create missing per-university allocation rows for an event."""
    from apps.universities.models import University

    existing = set(UniversityAllocation.objects.filter(event=event).values_list("university_id", flat=True))
    for university in University.objects.filter(active=True):
        if university.pk in existing:
            continue
        competitor_limit, guest_limit = DEFAULT_ALLOCATION_LIMITS[university.type]
        UniversityAllocation.objects.get_or_create(
            event=event,
            university=university,
            defaults={
                "competitor_limit": competitor_limit,
                "guest_limit": guest_limit,
            },
        )


def event_public_payload(event: Event, now=None) -> dict:
    now = now or timezone.now()
    return {
        "id": event.pk,
        "name": event.name,
        "slug": event.slug,
        "description": event.description,
        "rules_text": event.rules_text,
        "state": event.state,
        "timezone": event.timezone,
        "registration_opens_at": event.registration_opens_at.isoformat() if event.registration_opens_at else None,
        "registration_closes_at": event.registration_closes_at.isoformat() if event.registration_closes_at else None,
        "starts_at": event.starts_at.isoformat() if event.starts_at else None,
        "ends_at": event.ends_at.isoformat() if event.ends_at else None,
        "registration_open": event.registration_window_open(now),
        "registration_message": event.registration_window_reason(now),
                    "scoreboard_freeze_enabled": event.scoreboard_freeze_enabled,
            "results_published_at": event.results_published_at.isoformat() if event.results_published_at else None,
            "contact": {
            "name": event.leadership_contact_name,
            "email": event.leadership_contact_email,
            "phone": event.leadership_contact_phone,
            "note": event.leadership_contact_note,
        },
    }


def event_admin_payload(event: Event, now=None) -> dict:
    now = now or timezone.now()
    payload = event_public_payload(event, now)
    payload.update(
        {
            "created_by": (
                {"id": event.created_by_id, "full_name": event.created_by.full_name, "email": event.created_by.email}
                if event.created_by_id and event.created_by
                else None
            ),
            "responsible_administrator": (
                {
                    "id": event.responsible_administrator_id,
                    "full_name": event.responsible_administrator.full_name,
                    "email": event.responsible_administrator.email,
                }
                if event.responsible_administrator_id and event.responsible_administrator
                else None
            ),
            "competitor_capacity": event.competitor_capacity,
            "competitor_reserved": event.competitor_reserved,
            "competitor_available": (
                None if event.competitor_capacity is None else max(0, event.competitor_capacity - event.competitor_reserved)
            ),
            "guest_capacity": event.guest_capacity,
            "guest_reserved": event.guest_reserved,
            "guest_available": (
                None if event.guest_capacity is None else max(0, event.guest_capacity - event.guest_reserved)
            ),
            "published_at": event.published_at.isoformat() if event.published_at else None,
            "registration_closed_at": event.registration_closed_at.isoformat() if event.registration_closed_at else None,
            "started_at": event.started_at.isoformat() if event.started_at else None,
            "completed_at": event.completed_at.isoformat() if event.completed_at else None,
            "archived_at": event.archived_at.isoformat() if event.archived_at else None,
            "created_at": event.created_at.isoformat(),
            "updated_at": event.updated_at.isoformat(),
            "allowed_transitions": sorted(VALID_TRANSITIONS.get(event.state, set())),
        }
    )
    return payload


@transaction.atomic
def create_event(actor, data: dict, *, request=None) -> Event:
    _require_permission(actor, PermissionCode.EVENT_CONFIGURE)
    errors = validate_event_dates(data, require_all=False)
    name = " ".join((data.get("name") or "").split())
    if not name:
        errors.setdefault("name", []).append("Enter an event name.")
    slug = _normalize_slug(data.get("slug") or "", name)
    slug = _unique_slug(slug)
    if errors:
        raise _validation_error(errors)

    event = Event.objects.create(
        name=name,
        slug=slug,
        description=data.get("description", "") or "",
        rules_text=data.get("rules_text", "") or "",
        timezone=data.get("timezone") or "Africa/Dar_es_Salaam",
        registration_opens_at=data.get("registration_opens_at"),
        registration_closes_at=data.get("registration_closes_at"),
        starts_at=data.get("starts_at"),
        ends_at=data.get("ends_at"),
        scoreboard_freeze_enabled=bool(data.get("scoreboard_freeze_enabled", False)),
        leadership_contact_name=data.get("leadership_contact_name", "") or "",
        leadership_contact_email=data.get("leadership_contact_email", "") or "",
        leadership_contact_phone=data.get("leadership_contact_phone", "") or "",
        leadership_contact_note=data.get("leadership_contact_note", "") or "",
        competitor_capacity=data.get("competitor_capacity"),
        guest_capacity=data.get("guest_capacity"),
        created_by=actor,
        responsible_administrator=data.get("responsible_administrator") or actor,
    )
    ensure_event_allocations(event)
    audit.record(
        actor=actor,
        action_code="event.created",
        target_type="event",
        target_id=event.pk,
        event_id=event.pk,
        request=request,
        after={
            "name": event.name,
            "slug": event.slug,
            "state": event.state,
            "competitor_capacity": event.competitor_capacity,
            "guest_capacity": event.guest_capacity,
        },
    )
    return event


@transaction.atomic
def update_event(actor, event_id: int, data: dict, *, request=None, force: bool = False, reason: str = "") -> Event:
    _require_permission(actor, PermissionCode.EVENT_CONFIGURE)
    event = Event.objects.select_for_update().select_related("created_by", "responsible_administrator").filter(pk=event_id).first()
    if event is None:
        raise ApiError("NOT_FOUND", "Event not found.", 404)
    if event.state in (Event.State.ACTIVE, Event.State.FROZEN, Event.State.COMPLETED, Event.State.ARCHIVED):
        raise ApiError("EVENT_STATE_CONFLICT", "This event can no longer be edited.", 409, {"state": event.state})

    before = {
        "name": event.name,
        "description": event.description,
        "rules_text": event.rules_text,
        "timezone": event.timezone,
        "registration_opens_at": event.registration_opens_at.isoformat() if event.registration_opens_at else None,
        "registration_closes_at": event.registration_closes_at.isoformat() if event.registration_closes_at else None,
        "starts_at": event.starts_at.isoformat() if event.starts_at else None,
        "ends_at": event.ends_at.isoformat() if event.ends_at else None,
        "scoreboard_freeze_enabled": event.scoreboard_freeze_enabled,
        "leadership_contact_name": event.leadership_contact_name,
        "leadership_contact_email": event.leadership_contact_email,
        "leadership_contact_phone": event.leadership_contact_phone,
        "leadership_contact_note": event.leadership_contact_note,
        "competitor_capacity": event.competitor_capacity,
        "guest_capacity": event.guest_capacity,
        "responsible_administrator_id": event.responsible_administrator_id,
    }

    merged = {
        "registration_opens_at": data.get("registration_opens_at", event.registration_opens_at),
        "registration_closes_at": data.get("registration_closes_at", event.registration_closes_at),
        "starts_at": data.get("starts_at", event.starts_at),
        "ends_at": data.get("ends_at", event.ends_at),
    }
    errors = {}
    if event.state == Event.State.PUBLISHED:
        errors.update(validate_event_dates(merged, require_all=True))
    else:
        errors.update(validate_event_dates(merged, require_all=False))

    if "name" in data:
        name = " ".join((data.get("name") or "").split())
        if not name:
            errors.setdefault("name", []).append("Enter an event name.")
        event.name = name
    if "slug" in data and data.get("slug"):
        event.slug = _unique_slug(_normalize_slug(data["slug"], event.name), exclude_pk=event.pk)
    if "description" in data:
        event.description = data.get("description") or ""
    if "rules_text" in data:
        event.rules_text = data.get("rules_text") or ""
    if "timezone" in data:
        event.timezone = data.get("timezone") or event.timezone
    for field in ("registration_opens_at", "registration_closes_at", "starts_at", "ends_at"):
        if field in data:
            setattr(event, field, data.get(field))
    if "scoreboard_freeze_enabled" in data:
        event.scoreboard_freeze_enabled = bool(data["scoreboard_freeze_enabled"])
    for field in (
        "leadership_contact_name",
        "leadership_contact_email",
        "leadership_contact_phone",
        "leadership_contact_note",
    ):
        if field in data:
            setattr(event, field, data.get(field) or "")
    if "responsible_administrator" in data:
        event.responsible_administrator = data.get("responsible_administrator")

    for field, reserved_field, label in (
        ("competitor_capacity", "competitor_reserved", "competitor"),
        ("guest_capacity", "guest_reserved", "guest"),
    ):
        if field not in data:
            continue
        new_limit = data.get(field)
        reserved = getattr(event, reserved_field)
        if new_limit is not None and new_limit < reserved:
            if not force:
                raise ApiError(
                    "EVENT_CAPACITY_BELOW_RESERVED",
                    f"The {label} capacity cannot be lower than the reserved count.",
                    409,
                    {"reserved": reserved, "field": field},
                )
            if not (reason or "").strip():
                errors.setdefault("reason", []).append(
                    "A reason is required when lowering capacity below reserved slots."
                )
        setattr(event, field, new_limit)

    if errors:
        raise _validation_error(errors)
    event.save()
    audit.record(
        actor=actor,
        action_code="event.updated",
        target_type="event",
        target_id=event.pk,
        event_id=event.pk,
        reason=reason,
        request=request,
        before=before,
        after={
            "name": event.name,
            "description": event.description,
            "rules_text": event.rules_text,
            "timezone": event.timezone,
            "registration_opens_at": event.registration_opens_at.isoformat() if event.registration_opens_at else None,
            "registration_closes_at": event.registration_closes_at.isoformat() if event.registration_closes_at else None,
            "starts_at": event.starts_at.isoformat() if event.starts_at else None,
            "ends_at": event.ends_at.isoformat() if event.ends_at else None,
            "scoreboard_freeze_enabled": event.scoreboard_freeze_enabled,
            "results_published_at": event.results_published_at.isoformat() if event.results_published_at else None,
            "leadership_contact_name": event.leadership_contact_name,
            "leadership_contact_email": event.leadership_contact_email,
            "leadership_contact_phone": event.leadership_contact_phone,
            "leadership_contact_note": event.leadership_contact_note,
            "competitor_capacity": event.competitor_capacity,
            "guest_capacity": event.guest_capacity,
            "responsible_administrator_id": event.responsible_administrator_id,
        },
    )
    return event


def _transition_guards(event: Event, to_state: str, reason: str, now) -> list[str]:
    blocking: list[str] = []
    if event.state == Event.State.DRAFT and to_state == Event.State.PUBLISHED:
        errors = validate_event_dates(
            {
                "registration_opens_at": event.registration_opens_at,
                "registration_closes_at": event.registration_closes_at,
                "starts_at": event.starts_at,
                "ends_at": event.ends_at,
            },
            require_all=True,
        )
        blocking.extend(f"{field}: {' '.join(messages)}" for field, messages in errors.items())
        if not (event.name or "").strip():
            blocking.append("name: Enter an event name.")
        if not (event.timezone or "").strip():
            blocking.append("timezone: Enter an event timezone.")
    elif event.state == Event.State.PUBLISHED and to_state == Event.State.DRAFT:
        if event.registrations.filter(
            status__in=["SUBMITTED", "SLOT_RESERVED", "UNDER_REVIEW", "APPROVED"]
        ).exists():
            blocking.append("The event has registration applications and cannot be unpublished.")
    elif event.state == Event.State.PUBLISHED and to_state == Event.State.REGISTRATION_OPEN:
        if event.registration_opens_at is None:
            blocking.append("Registration opening date must be configured.")
        else:
            if now < event.registration_opens_at:
                blocking.append("Registration has not reached its opening date.")
            if event.registration_closes_at is not None and now >= event.registration_closes_at:
                blocking.append("Registration closing date has already passed.")
        active_allocations = UniversityAllocation.objects.filter(
            event=event, university__active=True
        ).count()
        if active_allocations == 0:
            blocking.append("At least one active university allocation is required.")
    elif event.state == Event.State.REGISTRATION_CLOSED and to_state == Event.State.REGISTRATION_OPEN:
        if not (reason or "").strip():
            blocking.append("A reason is required to reopen registration.")
        if event.registration_closes_at and now >= event.registration_closes_at:
            blocking.append("The configured registration closing date has passed. Update the event dates first.")
    elif event.state == Event.State.REGISTRATION_CLOSED and to_state == Event.State.ACTIVE:
        if event.starts_at is None or event.ends_at is None:
            blocking.append("Event start and end dates must be configured.")
        else:
            if now < event.starts_at and not (reason or "").strip():
                blocking.append("The configured event start date has not been reached. Provide a reason to start early.")
            if now >= event.ends_at:
                blocking.append("The configured event end date has passed.")
    return blocking


def registration_open_blockers(event: Event, now=None) -> list[str]:
    """Return the reasons that block opening registration for an event."""
    return _transition_guards(event, Event.State.REGISTRATION_OPEN, "", now or timezone.now())


@transaction.atomic
def transition_event(actor, event_id: int, to_state: str, *, reason: str = "", request=None) -> Event:
    _require_permission(actor, PermissionCode.EVENT_TRANSITION)
    if to_state not in Event.State.values:
        raise ApiError("VALIDATION_ERROR", "Unknown event state.", 400, {"fields": {"to_state": ["Unknown event state."]}})
    event = Event.objects.select_for_update().filter(pk=event_id).first()
    if event is None:
        raise ApiError("NOT_FOUND", "Event not found.", 404)
    allowed = VALID_TRANSITIONS.get(event.state, set())
    if to_state not in allowed:
        raise ApiError(
            "INVALID_TRANSITION",
            "This event state change is not allowed.",
            409,
            {"current_state": event.state, "requested_state": to_state, "allowed": sorted(allowed)},
        )
    now = timezone.now()
    if to_state == Event.State.REGISTRATION_OPEN:
        ensure_event_allocations(event)
    blocking = _transition_guards(event, to_state, reason, now)
    if blocking:
        raise ApiError(
            "TRANSITION_GUARD_FAILED",
            "The event does not meet the requirements for this state change.",
            422,
            {"blocking": blocking, "current_state": event.state, "requested_state": to_state},
        )

    previous = event.state
    event.state = to_state
    if to_state == Event.State.PUBLISHED:
        event.published_at = event.published_at or now
    elif to_state == Event.State.REGISTRATION_CLOSED:
        event.registration_closed_at = now
    elif to_state == Event.State.ACTIVE:
        event.started_at = event.started_at or now
    elif to_state == Event.State.COMPLETED:
        event.completed_at = now
    elif to_state == Event.State.ARCHIVED:
        event.archived_at = now
    event.save()
    archived_attachments_removed = 0
    if to_state == Event.State.ARCHIVED:
        from apps.challenges import services as challenge_services

        archived_attachments_removed = challenge_services.archive_event_attachments(event)

    audit.record(
        actor=actor,
        action_code="event.transitioned",
        target_type="event",
        target_id=event.pk,
        event_id=event.pk,
        reason=reason,
        request=request,
        outcome=AuditLog.Outcome.SUCCESS,
        before={"state": previous},
        after={"state": event.state, "archived_attachments_removed": archived_attachments_removed},
    )
    from apps.notifications import services as notifications

    if to_state == Event.State.ACTIVE:
        deadline = ""
        if event.ends_at:
            local_end = timezone.localtime(event.ends_at)
            deadline = f" The competition is scheduled to end on {local_end.strftime('%d %b %Y, %H:%M %Z')}."
        notifications.create_group_notification(
            event=event,
            category="COMPETITION",
            title="Competition Started",
            message=f"{event.name} is now live. Visit the Challenges section to begin solving.{deadline}",
            target_type="ALL",
            audience="PUBLIC",
            action_url="/challenges",
            dedupe_key=f"event-started:{event.pk}",
        )
    elif to_state == Event.State.COMPLETED:
        notifications.create_group_notification(
            event=event,
            category="COMPETITION",
            title="Competition Ended",
            message=(
                f"{event.name} has ended. Thank you for participating. "
                "Review the leaderboard for final standings and updates."
            ),
            target_type="ALL",
            audience="PUBLIC",
            action_url="/leaderboard",
            dedupe_key=f"event-ended:{event.pk}",
        )
    return event


@transaction.atomic
def set_scoreboard_freeze(actor, event_id: int, enabled: bool, *, reason: str = "", request=None) -> Event:
    _require_permission(actor, PermissionCode.LEADERBOARD_MANAGE)
    event = Event.objects.select_for_update().filter(pk=event_id).first()
    if event is None:
        raise ApiError("NOT_FOUND", "Event not found.", 404)
    before = event.scoreboard_freeze_enabled
    event.scoreboard_freeze_enabled = bool(enabled)
    event.save(update_fields=["scoreboard_freeze_enabled", "updated_at"])
    audit.record(
        actor=actor,
        action_code="leaderboard.freeze_changed",
        target_type="event",
        target_id=event.pk,
        event_id=event.pk,
        reason=reason,
        request=request,
        before={"scoreboard_freeze_enabled": before},
        after={"scoreboard_freeze_enabled": event.scoreboard_freeze_enabled},
    )
    return event


@transaction.atomic
def publish_results(actor, event_id: int, *, reason: str = "", request=None) -> Event:
    _require_permission(actor, PermissionCode.LEADERBOARD_MANAGE)
    event = Event.objects.select_for_update().filter(pk=event_id).first()
    if event is None:
        raise ApiError("NOT_FOUND", "Event not found.", 404)
    if event.state not in (Event.State.COMPLETED, Event.State.ARCHIVED):
        raise ApiError("EVENT_NOT_COMPLETED", "Results can only be published after the event is completed.", 409)
    if not (reason or "").strip():
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"reason": ["A reason is required to publish results."]}})
    if event.results_published_at is None:
        event.results_published_at = timezone.now()
        event.save(update_fields=["results_published_at", "updated_at"])
    audit.record(
        actor=actor,
        action_code="leaderboard.results_published",
        target_type="event",
        target_id=event.pk,
        event_id=event.pk,
        reason=reason,
        request=request,
        after={"results_published_at": event.results_published_at.isoformat()},
    )
    from apps.notifications import services as notifications

    notifications.create_group_notification(
        event=event,
        category="LEADERBOARD",
        title="Final Results Published",
        message=(
            f"The official final standings for {event.name} have been published. "
            "Visit the Leaderboard to review the results."
        ),
        target_type="ALL",
        audience="PUBLIC",
        action_url="/leaderboard",
        dedupe_key=f"event-results:{event.pk}",
    )
    notifications.create_group_notification(
        event=event,
        category="CERTIFICATES",
        title="Certificates Available",
        message=(
            "Official certificates are now being issued for eligible participants. "
            "Visit the Certificates section to view and download yours."
        ),
        target_type="ALL",
        audience="PUBLIC",
        action_url="/certificates",
        dedupe_key=f"event-certificates:{event.pk}",
    )
    return event


def list_public_events():
    return Event.objects.exclude(state__in=[Event.State.DRAFT, Event.State.ARCHIVED]).order_by("-starts_at", "id")


def get_public_event(slug: str) -> Event:
    event = Event.objects.filter(slug=slug).first()
    if event is None or event.state == Event.State.DRAFT:
        raise ApiError("NOT_FOUND", "Event not found.", 404)
    return event


def event_statistics(event: Event) -> dict:
    from apps.registrations.models import Registration, RegistrationStatus

    registrations = Registration.objects.filter(event=event)
    status_counts = {
        status: registrations.filter(status=status).count() for status in RegistrationStatus.values
    }
    by_audience = {
        audience: {
            "total": registrations.filter(audience=audience).count(),
            "approved": registrations.filter(audience=audience, status=RegistrationStatus.APPROVED).count(),
            "pending": registrations.filter(
                audience=audience,
                status__in=[RegistrationStatus.SLOT_RESERVED, RegistrationStatus.UNDER_REVIEW],
            ).count(),
        }
        for audience in ("COMPETITOR", "GUEST")
    }
    university_breakdown = []
    allocations = UniversityAllocation.objects.filter(event=event).select_related("university").order_by("university__name")
    for allocation in allocations:
        university_breakdown.append(
            {
                "university": {
                    "id": allocation.university_id,
                    "name": allocation.university.name,
                    "short_name": allocation.university.short_name,
                    "type": allocation.university.type,
                },
                "competitor_limit": allocation.competitor_limit,
                "competitor_reserved": allocation.competitor_reserved,
                "competitor_available": allocation.competitor_available,
                "guest_limit": allocation.guest_limit,
                "guest_reserved": allocation.guest_reserved,
                "guest_available": allocation.guest_available,
                "competitor_released": registrations.filter(
                    university_id=allocation.university_id,
                    audience="COMPETITOR",
                    capacity_released=True,
                ).count(),
                "guest_released": registrations.filter(
                    university_id=allocation.university_id,
                    audience="GUEST",
                    capacity_released=True,
                ).count(),
                "pending_reviews": registrations.filter(
                    university_id=allocation.university_id,
                    status__in=[RegistrationStatus.SLOT_RESERVED, RegistrationStatus.UNDER_REVIEW],
                ).count(),
            }
        )
    return {
        "event_id": event.pk,
        "state": event.state,
        "total_applications": registrations.count(),
        "status_counts": status_counts,
        "by_audience": by_audience,
        "pending_reviews": status_counts[RegistrationStatus.SLOT_RESERVED] + status_counts[RegistrationStatus.UNDER_REVIEW],
        "approved": status_counts[RegistrationStatus.APPROVED],
        "rejected": status_counts[RegistrationStatus.REJECTED],
        "cancelled": status_counts[RegistrationStatus.CANCELLED],
        "expired": status_counts[RegistrationStatus.EXPIRED],
        "released_slots": registrations.filter(capacity_released=True).count(),
        "capacity": {
            "competitor_capacity": event.competitor_capacity,
            "competitor_reserved": event.competitor_reserved,
            "guest_capacity": event.guest_capacity,
            "guest_reserved": event.guest_reserved,
        },
        "universities": university_breakdown,
    }
