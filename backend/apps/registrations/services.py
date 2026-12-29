"""Event registration applications, atomic slot allocation, review and expiry."""

from datetime import timedelta

from django.db import IntegrityError, transaction
from django.db.models import F, Q
from django.conf import settings
from django.utils import timezone

from apps.accounts.models import User, normalize_registration_number
from apps.accounts.roles import PermissionCode
from apps.audit import services as audit
from apps.audit.models import AuditLog
from apps.events.models import Event
from apps.notifications import services as notifications
from apps.notifications.models import Notification
from apps.registrations.models import (
    ACTIVE_APPLICATION_STATUSES,
    HOLDING_STATUSES,
    REVIEW_HOLDING_STATUSES,
    Registration,
    RegistrationStatus,
    RegistrationTransition,
    RegistrationVerification,
)
from apps.universities.models import DEFAULT_ALLOCATION_LIMITS, University, UniversityAllocation
from common.exceptions import ApiError
from common.policy import development_mode

REVIEW_WINDOW_HOURS = 72
EXTENSION_HOURS = 48
MAX_EXTENSIONS = 1
EXPIRY_WARNING_HOURS = 6
CONTACT_ROUTE = "Contact KIUT Digital Club through the event organisers."


class _CapacityError(Exception):
    pass


def _require_permission(actor, code: str) -> None:
    if actor is None or not getattr(actor, "is_authenticated", False):
        raise ApiError("NOT_AUTHENTICATED", "Authentication is required.", 401)
    if not actor.is_active or actor.account_status != User.AccountStatus.ACTIVE:
        raise ApiError("ACCOUNT_INACTIVE", "This account is not active.", 403)
    if not actor.has_permission(code):
        raise ApiError("FORBIDDEN", "You do not have permission to perform this action.", 403)
    if not actor.has_confirmed_mfa and not development_mode():
        raise ApiError("MFA_REQUIRED", "Multi-factor authentication is required for administrative access.", 403)


def _require_any_permission(actor, codes: list[str]) -> None:
    if actor is None or not getattr(actor, "is_authenticated", False):
        raise ApiError("NOT_AUTHENTICATED", "Authentication is required.", 401)
    if not actor.is_active or actor.account_status != User.AccountStatus.ACTIVE:
        raise ApiError("ACCOUNT_INACTIVE", "This account is not active.", 403)
    if not any(actor.has_permission(code) for code in codes):
        raise ApiError("FORBIDDEN", "You do not have permission to perform this action.", 403)
    if not actor.has_confirmed_mfa and not development_mode():
        raise ApiError("MFA_REQUIRED", "Multi-factor authentication is required for administrative access.", 403)


def _validation_error(fields: dict[str, list[str]]) -> ApiError:
    return ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": fields})


def configured_event() -> Event:
    """Resolve the single configured competition on the server."""
    slug = getattr(settings, "CONFIGURED_COMPETITION_SLUG", "kiut-cyber-competition")
    event = Event.objects.filter(slug=slug).exclude(state=Event.State.DRAFT).first()
    if event is None:
        raise ApiError(
            "COMPETITION_NOT_CONFIGURED",
            "The competition is not configured yet. Contact the organisers.",
            503,
        )
    return event


def configured_registration_options(*, now=None) -> dict:
    now = now or timezone.now()
    event = configured_event()
    listed = University.objects.filter(active=True, is_unlisted=False)
    listed_ids = set(listed.values_list("id", flat=True))
    allocated_ids = set(
        UniversityAllocation.objects.filter(event=event, university_id__in=listed_ids).values_list(
            "university_id", flat=True
        )
    )
    for university in listed:
        if university.pk not in allocated_ids:
            _ensure_allocation(event, university)
    allocations = (
        UniversityAllocation.objects.filter(event=event, university__in=listed)
        .select_related("university")
        .order_by("university__name")
    )
    return {
        "event": {
            "id": event.pk,
            "slug": event.slug,
            "name": event.name,
            "state": event.state,
            "starts_at": event.starts_at.isoformat() if event.starts_at else None,
            "ends_at": event.ends_at.isoformat() if event.ends_at else None,
            "registration_open": event.registration_window_open(now),
            "registration_message": event.registration_window_reason(now),
        },
        "universities": [allocation_option_payload(event, item, now) for item in allocations],
        "contact": event_contact_payload(event),
    }


def _is_stale(registration: Registration, now) -> bool:
    return bool(
        registration.status in REVIEW_HOLDING_STATUSES
        and registration.review_deadline_at
        and registration.review_deadline_at <= now
    )


def _assert_registration_open(event: Event, now) -> None:
    if event.state != Event.State.REGISTRATION_OPEN:
        raise ApiError(
            "REGISTRATION_NOT_OPEN",
            "Registration is not open for this event.",
            409,
            {"event_state": event.state, "reason": event.registration_window_reason(now)},
        )
    if event.registration_opens_at is None:
        raise ApiError("REGISTRATION_NOT_OPEN", "Registration opening date is not configured.", 409, {"event_state": event.state})
    if now < event.registration_opens_at:
        raise ApiError(
            "REGISTRATION_NOT_OPEN",
            "Registration has not opened yet.",
            409,
            {"event_state": event.state, "reason": "BEFORE_OPEN"},
        )
    if event.registration_closes_at is not None and now >= event.registration_closes_at:
        raise ApiError(
            "REGISTRATION_NOT_OPEN",
            "Registration has closed for this event.",
            409,
            {"event_state": event.state, "reason": "AFTER_CLOSE"},
        )
    if event.ends_at and now >= event.ends_at:
        raise ApiError("REGISTRATION_NOT_OPEN", "The event has already ended.", 409, {"event_state": event.state})


def _capacity_available(limit, reserved) -> bool:
    return limit is None or reserved < limit


def _allocation_for(event: Event, university: University) -> UniversityAllocation | None:
    return UniversityAllocation.objects.filter(event=event, university=university).first()


def _ensure_allocation(event: Event, university: University) -> UniversityAllocation:
    allocation = _allocation_for(event, university)
    if allocation is not None:
        return allocation
    competitor_limit, guest_limit = DEFAULT_ALLOCATION_LIMITS[university.type]
    allocation, _ = UniversityAllocation.objects.get_or_create(
        event=event,
        university=university,
        defaults={"competitor_limit": competitor_limit, "guest_limit": guest_limit},
    )
    return allocation


def _guest_capacity_available(event: Event, allocation: UniversityAllocation | None, university: University) -> bool:
    if not university.active or allocation is None:
        return False
    return _capacity_available(event.guest_capacity, event.guest_reserved) and _capacity_available(
        allocation.guest_limit, allocation.guest_reserved
    )


def availability_for_user(user, event: Event, now=None) -> dict:
    now = now or timezone.now()
    registration_open = event.registration_window_open(now)
    university = user.university if getattr(user, "university_id", None) else None
    university_active = bool(university and university.active)
    allocation = _allocation_for(event, university) if university else None
    competitor_available = bool(
        registration_open
        and university_active
        and _capacity_available(event.competitor_capacity, event.competitor_reserved)
        and allocation is not None
        and _capacity_available(allocation.competitor_limit, allocation.competitor_reserved)
    )
    guest_available = bool(
        registration_open
        and university_active
        and _guest_capacity_available(event, allocation, university)
    )
    audience = user.account_category if user.account_category in (Registration.Audience.COMPETITOR, Registration.Audience.GUEST) else None
    can_apply = bool(
        audience
        and (
            (audience == Registration.Audience.COMPETITOR and competitor_available)
            or (audience == Registration.Audience.GUEST and guest_available)
        )
    )
    if not registration_open:
        message = event.registration_window_reason(now)
    elif university is None:
        message = "Your account has no university. Contact the event organisers."
    elif not university_active:
        message = "Your university is not active for this event."
    elif allocation is None:
        message = "Your university is not configured for this event."
    elif audience is None:
        message = "Only competitor and guest accounts can apply to an event."
    elif can_apply:
        message = "You can apply to this event."
    elif audience == Registration.Audience.COMPETITOR and not competitor_available and guest_available:
        message = "Competitor places for your university are full. Guest places are available."
    elif audience == Registration.Audience.COMPETITOR and not competitor_available:
        message = "All places for your university are full. Released slots become available again."
    elif not guest_available:
        message = "Guest places for your university are full."
    else:
        message = "You cannot apply at this time."
    return {
        "event": {"id": event.pk, "slug": event.slug, "name": event.name, "state": event.state},
        "registration_open": registration_open,
        "university": (
            {"id": university.pk, "name": university.name, "short_name": university.short_name, "type": university.type}
            if university
            else None
        ),
        "audience": audience,
        "competitor_available": bool(competitor_available),
        "guest_available": bool(guest_available),
        "can_apply": can_apply,
        "message": message,
    }


def _increment_capacity(event: Event, allocation: UniversityAllocation, audience: str) -> None:
    with transaction.atomic():
        if audience == Registration.Audience.COMPETITOR:
            event_updated = (
                Event.objects.filter(pk=event.pk)
                .filter(Q(competitor_capacity__isnull=True) | Q(competitor_reserved__lt=F("competitor_capacity")))
                .update(competitor_reserved=F("competitor_reserved") + 1)
            )
            if not event_updated:
                raise _CapacityError("event")
            allocation_updated = (
                UniversityAllocation.objects.filter(pk=allocation.pk)
                .filter(Q(competitor_limit__isnull=True) | Q(competitor_reserved__lt=F("competitor_limit")))
                .update(competitor_reserved=F("competitor_reserved") + 1)
            )
            if not allocation_updated:
                raise _CapacityError("university")
        else:
            event_updated = (
                Event.objects.filter(pk=event.pk)
                .filter(Q(guest_capacity__isnull=True) | Q(guest_reserved__lt=F("guest_capacity")))
                .update(guest_reserved=F("guest_reserved") + 1)
            )
            if not event_updated:
                raise _CapacityError("event")
            allocation_updated = (
                UniversityAllocation.objects.filter(pk=allocation.pk)
                .filter(Q(guest_limit__isnull=True) | Q(guest_reserved__lt=F("guest_limit")))
                .update(guest_reserved=F("guest_reserved") + 1)
            )
            if not allocation_updated:
                raise _CapacityError("university")


def _record_transition(registration: Registration, from_status: str, to_status: str, actor=None, reason: str = "") -> None:
    RegistrationTransition.objects.create(
        registration=registration,
        from_status=from_status,
        to_status=to_status,
        actor=actor,
        reason=reason,
    )


def _refresh(registration: Registration) -> Registration:
    return Registration.objects.select_related("event", "university", "user").get(pk=registration.pk)


def _release_capacity(registration: Registration, reason: str, actor=None, request=None) -> bool:
    """Release one held seat atomically. Caller must hold the registration lock."""
    if registration.capacity_released:
        return False
    now = timezone.now()
    if registration.audience == Registration.Audience.COMPETITOR:
        event_updated = Event.objects.filter(pk=registration.event_id, competitor_reserved__gt=0).update(
            competitor_reserved=F("competitor_reserved") - 1
        )
        allocation_updated = UniversityAllocation.objects.filter(
            event_id=registration.event_id,
            university_id=registration.university_id,
            competitor_reserved__gt=0,
        ).update(competitor_reserved=F("competitor_reserved") - 1)
    else:
        event_updated = Event.objects.filter(pk=registration.event_id, guest_reserved__gt=0).update(
            guest_reserved=F("guest_reserved") - 1
        )
        allocation_updated = UniversityAllocation.objects.filter(
            event_id=registration.event_id,
            university_id=registration.university_id,
            guest_reserved__gt=0,
        ).update(guest_reserved=F("guest_reserved") - 1)
    if not event_updated or not allocation_updated:
        raise ApiError("CAPACITY_INTEGRITY_ERROR", "Slot counters are inconsistent. No capacity was released.", 409)

    registration.capacity_released = True
    registration.released_at = now
    registration.release_reason = reason
    registration.save(update_fields=["capacity_released", "released_at", "release_reason", "updated_at"])
    audit.record(
        actor=actor,
        action_code="registration.slot_released",
        target_type="registration",
        target_id=registration.pk,
        event_id=registration.event_id,
        reason=reason,
        request=request,
        after={
            "audience": registration.audience,
            "university_id": registration.university_id,
            "capacity_released": True,
        },
    )
    return True


def submit_application(actor, event_slug: str, *, request=None, now=None) -> Registration:
    if actor is None or not getattr(actor, "is_authenticated", False):
        raise ApiError("NOT_AUTHENTICATED", "Authentication is required.", 401)
    if not actor.is_active or actor.account_status != User.AccountStatus.ACTIVE:
        raise ApiError("ACCOUNT_INACTIVE", "This account is not active.", 403)
    if actor.account_category not in (Registration.Audience.COMPETITOR, Registration.Audience.GUEST):
        raise ApiError("NOT_ELIGIBLE", "Only competitor and guest accounts can apply to an event.", 403)
    now = now or timezone.now()
    event = Event.objects.filter(slug=event_slug).first()
    if event is None:
        raise ApiError("NOT_FOUND", "Event not found.", 404)
    _assert_registration_open(event, now)

    university = actor.university
    if university is None or not university.active:
        raise ApiError("NOT_ELIGIBLE", "Your account has no active university for this event.", 403)
    audience = actor.account_category
    registration_number = actor.registration_number if audience == Registration.Audience.COMPETITOR else ""
    normalized = normalize_registration_number(registration_number) if registration_number else ""
    if audience == Registration.Audience.COMPETITOR and not normalized:
        raise ApiError("NOT_ELIGIBLE", "Your account has no student ID or registration number.", 403)

    if Registration.objects.filter(event=event, user=actor, status__in=ACTIVE_APPLICATION_STATUSES).exists():
        raise ApiError(
            "DUPLICATE_REGISTRATION",
            "You already have an active application for this event.",
            409,
            {"event": event.slug},
        )
    if audience == Registration.Audience.COMPETITOR and Registration.objects.filter(
        event=event,
        university=university,
        audience=Registration.Audience.COMPETITOR,
        registration_number_normalized=normalized,
        status__in=ACTIVE_APPLICATION_STATUSES,
    ).exists():
        raise ApiError(
            "DUPLICATE_REGISTRATION_NUMBER",
            "This student ID or registration number is already used for this event and university.",
            409,
        )

    allocation = _ensure_allocation(event, university)

    try:
        with transaction.atomic():
            _increment_capacity(event, allocation, audience)
            deadline = now + timedelta(hours=REVIEW_WINDOW_HOURS)
            registration = Registration.objects.create(
                event=event,
                user=actor,
                university=university,
                audience=audience,
                status=RegistrationStatus.SLOT_RESERVED,
                registration_number=registration_number,
                registration_number_normalized=normalized,
                submitted_at=now,
                reservation_created_at=now,
                review_deadline_at=deadline,
                original_review_deadline_at=deadline,
            )
            _record_transition(registration, "", RegistrationStatus.SLOT_RESERVED, actor, "Application submitted and slot reserved")
            registration.status = RegistrationStatus.UNDER_REVIEW
            registration.save(update_fields=["status", "updated_at"])
            _record_transition(registration, RegistrationStatus.SLOT_RESERVED, RegistrationStatus.UNDER_REVIEW, actor, "Queued for review")
            audit.record(
                actor=actor,
                action_code="registration.application_submitted",
                target_type="registration",
                target_id=registration.pk,
                event_id=event.pk,
                request=request,
                after={
                    "audience": audience,
                    "status": RegistrationStatus.UNDER_REVIEW,
                    "university_id": university.pk,
                    "review_deadline_at": deadline.isoformat(),
                },
            )
            audit.record(
                actor=actor,
                action_code="registration.slot_reserved",
                target_type="registration",
                target_id=registration.pk,
                event_id=event.pk,
                request=request,
                after={"audience": audience, "university_id": university.pk},
            )
            notifications.notify(
                user=actor,
                event=event,
                kind=Notification.Kind.APPLICATION_RECEIVED,
                title="Application received",
                message=(
                    f"Your {audience.lower()} application for {event.name} was received. "
                    f"It will be reviewed within {REVIEW_WINDOW_HOURS} hours."
                ),
                data={"registration_id": registration.pk, "event_slug": event.slug},
            )
            notifications.notify(
                user=actor,
                event=event,
                kind=Notification.Kind.RESERVATION_CREATED,
                title="Place reserved",
                message=(
                    f"A {audience.lower()} place at {university.short_name} is reserved for you. "
                    f"The review deadline is {deadline.isoformat()}."
                ),
                data={
                    "registration_id": registration.pk,
                    "event_slug": event.slug,
                    "review_deadline_at": deadline.isoformat(),
                },
            )
            return _refresh(registration)
    except _CapacityError as exc:
        fresh_event = Event.objects.get(pk=event.pk)
        fresh_allocation = UniversityAllocation.objects.filter(pk=allocation.pk).first()
        guest_available = _guest_capacity_available(fresh_event, fresh_allocation, university)
        details = {
            "university": university.pk,
            "university_short_name": university.short_name,
            "audience": audience,
            "guest_available": guest_available,
            "contact": event_contact_payload(event),
            "scope": str(exc),
        }
        if audience == Registration.Audience.COMPETITOR and guest_available:
            raise ApiError(
                "COMPETITOR_CAPACITY_FULL",
                "Competitor places for your university are full. Guest places are available.",
                409,
                details,
            )
        raise ApiError(
            "ALL_CAPACITY_FULL",
            "All available places for your university are full.",
            409,
            details,
        )
    except IntegrityError:
        raise ApiError(
            "DUPLICATE_REGISTRATION",
            "You already have an active application for this event.",
            409,
            {"event": event.slug},
        )


def cancel_registration(actor, registration_id: int, *, reason: str = "", request=None) -> Registration:
    now = timezone.now()
    with transaction.atomic():
        registration = (
            Registration.objects.select_for_update()
            .select_related("event", "university", "user")
            .filter(pk=registration_id)
            .first()
        )
        if registration is None:
            raise ApiError("NOT_FOUND", "Application not found.", 404)
        if registration.user_id != actor.pk:
            raise ApiError("FORBIDDEN", "You can only cancel your own application.", 403)
        if registration.status not in (
            RegistrationStatus.SUBMITTED,
            RegistrationStatus.SLOT_RESERVED,
            RegistrationStatus.UNDER_REVIEW,
            RegistrationStatus.APPROVED,
        ):
            raise ApiError(
                "NOT_CANCELLABLE",
                "This application can no longer be cancelled.",
                409,
                {"status": registration.status},
            )
        previous = registration.status
        release = previous in HOLDING_STATUSES
        release_reason = "CANCELLED_BEFORE_START" if previous == RegistrationStatus.APPROVED else "CANCELLED_BEFORE_DECISION"
        if previous == RegistrationStatus.APPROVED and registration.event.has_started(now):
            release = False
            release_reason = "AFTER_EVENT_START"
        registration.status = RegistrationStatus.CANCELLED
        registration.cancelled_at = now
        registration.cancelled_by = actor
        registration.cancellation_reason = (reason or "").strip()[:500]
        registration.save(
            update_fields=["status", "cancelled_at", "cancelled_by", "cancellation_reason", "updated_at"]
        )
        _record_transition(registration, previous, RegistrationStatus.CANCELLED, actor, registration.cancellation_reason or "Cancelled by applicant")
        released = _release_capacity(registration, release_reason, actor=actor, request=request) if release else False
        if previous == RegistrationStatus.APPROVED and not release:
            registration.release_reason = release_reason
            registration.save(update_fields=["release_reason", "updated_at"])
        audit.record(
            actor=actor,
            action_code="registration.cancelled",
            target_type="registration",
            target_id=registration.pk,
            event_id=registration.event_id,
            reason=registration.cancellation_reason,
            request=request,
            before={"status": previous},
            after={"status": RegistrationStatus.CANCELLED, "slot_released": released, "release_reason": release_reason},
        )
        notifications.notify(
            user=registration.user,
            event=registration.event,
            kind=Notification.Kind.APPLICATION_CANCELLED,
            title="Application cancelled",
            message=f"Your application for {registration.event.name} was cancelled.",
            data={"registration_id": registration.pk, "event_slug": registration.event.slug, "slot_released": released},
        )
        return _refresh(registration)


def record_verification(
    actor,
    registration_id: int,
    *,
    verification_type: str,
    outcome: str,
    notes: str = "",
    request=None,
) -> RegistrationVerification:
    _require_permission(actor, PermissionCode.REGISTRATION_REVIEW)
    if verification_type not in RegistrationVerification.VerificationType.values:
        raise _validation_error({"verification_type": ["Unknown verification type."]})
    if outcome not in RegistrationVerification.Outcome.values:
        raise _validation_error({"outcome": ["Unknown verification outcome."]})
    notes = (notes or "").strip()
    if outcome == RegistrationVerification.Outcome.MORE_INFORMATION_REQUESTED and not notes:
        raise _validation_error({"notes": ["Describe the information that the applicant must provide."]})

    now = timezone.now()
    existing = Registration.objects.select_related("event", "user").filter(pk=registration_id).first()
    if existing is None:
        raise ApiError("NOT_FOUND", "Application not found.", 404)
    if _is_stale(existing, now):
        expire_registration(existing.pk, now=now, request=request)
        raise ApiError("NOT_IN_REVIEW", "The reservation expired before verification.", 409, {"status": RegistrationStatus.EXPIRED})

    with transaction.atomic():
        registration = (
            Registration.objects.select_for_update()
            .select_related("event", "university", "user")
            .filter(pk=registration_id)
            .first()
        )
        if registration is None:
            raise ApiError("NOT_FOUND", "Application not found.", 404)
        if registration.status not in REVIEW_HOLDING_STATUSES:
            raise ApiError(
                "NOT_IN_REVIEW",
                "This application is not in the review queue.",
                409,
                {"status": registration.status},
            )
        if _is_stale(registration, now):
            raise ApiError("NOT_IN_REVIEW", "The reservation has expired.", 409, {"status": registration.status})

        verification = RegistrationVerification.objects.create(
            registration=registration,
            verification_type=verification_type,
            outcome=outcome,
            notes=notes,
            verifier=actor,
        )
        before_status = registration.verification_status
        if outcome == RegistrationVerification.Outcome.PASSED:
            registration.verification_status = Registration.VerificationStatus.VERIFIED
            registration.verified_at = now
            registration.information_request_message = ""
            registration.information_requested_at = None
        elif outcome == RegistrationVerification.Outcome.FAILED:
            registration.verification_status = Registration.VerificationStatus.FAILED
        else:
            registration.verification_status = Registration.VerificationStatus.MORE_INFORMATION_REQUESTED
            registration.information_requested_at = now
            registration.information_request_message = notes
        registration.save(
            update_fields=[
                "verification_status",
                "verified_at",
                "information_requested_at",
                "information_request_message",
                "updated_at",
            ]
        )
        audit.record(
            actor=actor,
            action_code="registration.verified",
            target_type="registration",
            target_id=registration.pk,
            event_id=registration.event_id,
            request=request,
            before={"verification_status": before_status},
            after={
                "verification_type": verification_type,
                "outcome": outcome,
                "verification_status": registration.verification_status,
            },
        )
        if outcome == RegistrationVerification.Outcome.MORE_INFORMATION_REQUESTED:
            notifications.notify(
                user=registration.user,
                event=registration.event,
                kind=Notification.Kind.MORE_INFORMATION_REQUESTED,
                title="More information requested",
                message=f"The organiser requested more information for {registration.event.name}: {notes}",
                data={"registration_id": registration.pk, "event_slug": registration.event.slug},
            )
        else:
            notifications.notify(
                user=registration.user,
                event=registration.event,
                kind=Notification.Kind.VERIFICATION_COMPLETED,
                title="Verification completed",
                message=(
                    f"Verification for your application to {registration.event.name} "
                    f"{'passed' if outcome == RegistrationVerification.Outcome.PASSED else 'did not pass'}."
                ),
                data={"registration_id": registration.pk, "event_slug": registration.event.slug},
            )
        return verification


def decide_registration(
    actor,
    registration_id: int,
    *,
    decision: str,
    reason: str = "",
    request=None,
) -> Registration:
    _require_permission(actor, PermissionCode.REGISTRATION_DECIDE)
    if decision not in Registration.Decision.values:
        raise _validation_error({"decision": ["Choose APPROVED or REJECTED."]})
    reason = (reason or "").strip()
    if decision == Registration.Decision.REJECTED and not reason:
        raise _validation_error({"reason": ["A reason is required when rejecting an application."]})

    now = timezone.now()
    existing = Registration.objects.select_related("event", "user").filter(pk=registration_id).first()
    if existing is None:
        raise ApiError("NOT_FOUND", "Application not found.", 404)
    if existing.user_id == actor.pk:
        raise ApiError("SELF_DECISION", "You cannot decide your own registration.", 403)
    if _is_stale(existing, now):
        expire_registration(existing.pk, now=now, request=request)
        raise ApiError("NOT_IN_REVIEW", "The reservation expired before a decision was made.", 409, {"status": RegistrationStatus.EXPIRED})

    with transaction.atomic():
        registration = (
            Registration.objects.select_for_update()
            .select_related("event", "university", "user")
            .filter(pk=registration_id)
            .first()
        )
        if registration is None:
            raise ApiError("NOT_FOUND", "Application not found.", 404)
        if registration.user_id == actor.pk:
            raise ApiError("SELF_DECISION", "You cannot decide your own registration.", 403)
        if registration.status in (RegistrationStatus.APPROVED, RegistrationStatus.REJECTED):
            raise ApiError(
                "ALREADY_DECIDED",
                "This application has already been decided.",
                409,
                {"status": registration.status},
            )
        if registration.status not in REVIEW_HOLDING_STATUSES:
            raise ApiError(
                "NOT_IN_REVIEW",
                "This application is not in the review queue.",
                409,
                {"status": registration.status},
            )
        if _is_stale(registration, now):
            raise ApiError("NOT_IN_REVIEW", "The reservation has expired.", 409, {"status": registration.status})

        previous = registration.status
        registration.decision = decision
        registration.decision_reason = reason[:500]
        registration.decided_at = now
        registration.decided_by = actor
        if decision == Registration.Decision.APPROVED:
            registration.status = RegistrationStatus.APPROVED
            registration.save(
                update_fields=["status", "decision", "decision_reason", "decided_at", "decided_by", "updated_at"]
            )
            # The account becomes active only when an administrator approves
            # the registration. Pending accounts can log in and see status, but
            # cannot access competition privileges before approval.
            if registration.user.account_status != User.AccountStatus.ACTIVE:
                registration.user.account_status = User.AccountStatus.ACTIVE
                registration.user.save(update_fields=["account_status", "updated_at"])
            from apps.tickets import services as ticket_services

            ticket_services.issue_ticket_for_registration(registration, actor=actor, request=request)
            _record_transition(registration, previous, RegistrationStatus.APPROVED, actor, reason or "Approved")
            audit.record(
                actor=actor,
                action_code="registration.approved",
                target_type="registration",
                target_id=registration.pk,
                event_id=registration.event_id,
                reason=reason,
                request=request,
                before={"status": previous},
                after={"status": RegistrationStatus.APPROVED},
            )
            notifications.notify(
                user=registration.user,
                event=registration.event,
                kind=Notification.Kind.APPLICATION_APPROVED,
                title="Application approved",
                message=f"Your application for {registration.event.name} was approved.",
                data={"registration_id": registration.pk, "event_slug": registration.event.slug},
            )
        else:
            registration.status = RegistrationStatus.REJECTED
            registration.save(
                update_fields=["status", "decision", "decision_reason", "decided_at", "decided_by", "updated_at"]
            )
            _record_transition(registration, previous, RegistrationStatus.REJECTED, actor, reason)
            _release_capacity(registration, "REJECTED", actor=actor, request=request)
            audit.record(
                actor=actor,
                action_code="registration.rejected",
                target_type="registration",
                target_id=registration.pk,
                event_id=registration.event_id,
                reason=reason,
                request=request,
                before={"status": previous},
                after={"status": RegistrationStatus.REJECTED},
            )
            notifications.notify(
                user=registration.user,
                event=registration.event,
                kind=Notification.Kind.APPLICATION_REJECTED,
                title="Application rejected",
                message=f"Your application for {registration.event.name} was rejected. Reason: {reason}",
                data={"registration_id": registration.pk, "event_slug": registration.event.slug, "reason": reason},
            )
        return _refresh(registration)


def extend_reservation(actor, registration_id: int, *, reason: str, request=None) -> Registration:
    _require_any_permission(actor, [PermissionCode.REGISTRATION_REVIEW, PermissionCode.REGISTRATION_DECIDE])
    reason = (reason or "").strip()
    if not reason:
        raise _validation_error({"reason": ["A reason is required to extend a reservation."]})
    now = timezone.now()
    existing = Registration.objects.select_related("event", "user").filter(pk=registration_id).first()
    if existing is None:
        raise ApiError("NOT_FOUND", "Application not found.", 404)
    if existing.status == RegistrationStatus.EXPIRED:
        raise ApiError("RESERVATION_EXPIRED", "The reservation has already expired.", 409)
    if _is_stale(existing, now):
        expire_registration(existing.pk, now=now, request=request)
        raise ApiError("RESERVATION_EXPIRED", "The reservation has already expired.", 409)

    with transaction.atomic():
        registration = (
            Registration.objects.select_for_update()
            .select_related("event", "university", "user")
            .filter(pk=registration_id)
            .first()
        )
        if registration is None:
            raise ApiError("NOT_FOUND", "Application not found.", 404)
        if registration.status == RegistrationStatus.EXPIRED:
            raise ApiError("RESERVATION_EXPIRED", "The reservation has already expired.", 409)
        if registration.status not in REVIEW_HOLDING_STATUSES:
            raise ApiError("NOT_IN_REVIEW", "Only reservations in review can be extended.", 409, {"status": registration.status})
        if registration.review_deadline_at is None or now >= registration.review_deadline_at:
            raise ApiError("RESERVATION_EXPIRED", "The reservation has already expired.", 409)
        if registration.extension_count >= MAX_EXTENSIONS:
            raise ApiError(
                "EXTENSION_LIMIT_REACHED",
                "This reservation has already received its one allowed extension.",
                409,
            )
        before_deadline = registration.review_deadline_at
        new_deadline = before_deadline + timedelta(hours=EXTENSION_HOURS)
        registration.review_deadline_at = new_deadline
        registration.extension_count += 1
        registration.extension_granted_at = now
        registration.extended_by = actor
        registration.extension_reason = reason[:500]
        registration.save(
            update_fields=[
                "review_deadline_at",
                "extension_count",
                "extension_granted_at",
                "extended_by",
                "extension_reason",
                "updated_at",
            ]
        )
        audit.record(
            actor=actor,
            action_code="registration.reservation_extended",
            target_type="registration",
            target_id=registration.pk,
            event_id=registration.event_id,
            reason=reason,
            request=request,
            before={"review_deadline_at": before_deadline.isoformat()},
            after={"review_deadline_at": new_deadline.isoformat(), "extension_count": registration.extension_count},
        )
        notifications.notify(
            user=registration.user,
            event=registration.event,
            kind=Notification.Kind.RESERVATION_EXTENDED,
            title="Reservation extended",
            message=f"Your review deadline for {registration.event.name} was extended to {new_deadline.isoformat()}.",
            data={
                "registration_id": registration.pk,
                "event_slug": registration.event.slug,
                "review_deadline_at": new_deadline.isoformat(),
            },
        )
        return _refresh(registration)


def expire_registration(registration_id: int, *, now=None, request=None) -> Registration | None:
    now = now or timezone.now()
    with transaction.atomic():
        registration = (
            Registration.objects.select_for_update()
            .select_related("event", "university", "user")
            .filter(pk=registration_id)
            .first()
        )
        if registration is None:
            return None
        if registration.status not in REVIEW_HOLDING_STATUSES:
            return None
        if not registration.review_deadline_at or registration.review_deadline_at > now:
            return None
        previous = registration.status
        registration.status = RegistrationStatus.EXPIRED
        registration.save(update_fields=["status", "updated_at"])
        _record_transition(registration, previous, RegistrationStatus.EXPIRED, None, "Review window expired")
        _release_capacity(registration, "EXPIRED", actor=None, request=request)
        audit.record(
            actor=None,
            action_code="registration.expired",
            target_type="registration",
            target_id=registration.pk,
            event_id=registration.event_id,
            request=request,
            outcome=AuditLog.Outcome.SUCCESS,
            before={"status": previous},
            after={"status": RegistrationStatus.EXPIRED},
        )
        notifications.notify(
            user=registration.user,
            event=registration.event,
            kind=Notification.Kind.RESERVATION_EXPIRED,
            title="Reservation expired",
            message=(
                f"Your reservation for {registration.event.name} expired because the review window ended. "
                "You can apply again while registration remains open."
            ),
            data={"registration_id": registration.pk, "event_slug": registration.event.slug},
        )
        return _refresh(registration)


def expire_stale_reservations(*, now=None, request=None) -> dict:
    now = now or timezone.now()
    expired_ids = list(
        Registration.objects.filter(
            status__in=REVIEW_HOLDING_STATUSES,
            review_deadline_at__isnull=False,
            review_deadline_at__lte=now,
        ).values_list("pk", flat=True)
    )
    expired_count = 0
    for registration_id in expired_ids:
        if expire_registration(registration_id, now=now, request=request):
            expired_count += 1

    warning_cutoff = now + timedelta(hours=EXPIRY_WARNING_HOURS)
    warning_ids = list(
        Registration.objects.filter(
            status__in=REVIEW_HOLDING_STATUSES,
            review_deadline_at__gt=now,
            review_deadline_at__lte=warning_cutoff,
            expiry_warning_sent_at__isnull=True,
        ).values_list("pk", flat=True)
    )
    warning_count = 0
    for registration_id in warning_ids:
        registration = (
            Registration.objects.select_related("event", "user").filter(pk=registration_id).first()
        )
        if registration is None:
            continue
        claimed = Registration.objects.filter(pk=registration.pk, expiry_warning_sent_at__isnull=True).update(
            expiry_warning_sent_at=now
        )
        if not claimed:
            continue
        warning_count += 1
        notifications.notify(
            user=registration.user,
            event=registration.event,
            kind=Notification.Kind.RESERVATION_EXPIRING,
            title="Reservation expiring soon",
            message=(
                f"Your reserved place for {registration.event.name} expires at "
                f"{registration.review_deadline_at.isoformat()}."
            ),
            data={
                "registration_id": registration.pk,
                "event_slug": registration.event.slug,
                "review_deadline_at": registration.review_deadline_at.isoformat(),
            },
        )
    return {"expired": expired_count, "warnings_sent": warning_count}


def released_counts_for_allocation(event_id: int, university_id: int, audience: str) -> int:
    return Registration.objects.filter(
        event_id=event_id,
        university_id=university_id,
        audience=audience,
        capacity_released=True,
    ).count()


# ---------------------------------------------------------------------------
# Payloads
# ---------------------------------------------------------------------------


def _university_payload(university: University) -> dict:
    return {
        "id": university.pk,
        "name": university.name,
        "short_name": university.short_name,
        "type": university.type,
        "is_unlisted": university.is_unlisted,
    }


def _event_summary(event: Event) -> dict:
    return {
        "id": event.pk,
        "slug": event.slug,
        "name": event.name,
        "state": event.state,
        "starts_at": event.starts_at.isoformat() if event.starts_at else None,
        "ends_at": event.ends_at.isoformat() if event.ends_at else None,
    }


def participant_payload(registration: Registration) -> dict:
    return {
        "id": registration.pk,
        "event": _event_summary(registration.event),
        "university": _university_payload(registration.university),
        "audience": registration.audience,
        "status": registration.status,
        "registration_number": (
            registration.registration_number if registration.audience == Registration.Audience.COMPETITOR else ""
        ),
        "submitted_at": registration.submitted_at.isoformat(),
        "reservation_created_at": (
            registration.reservation_created_at.isoformat() if registration.reservation_created_at else None
        ),
        "review_deadline_at": registration.review_deadline_at.isoformat() if registration.review_deadline_at else None,
        "extension_granted_at": registration.extension_granted_at.isoformat() if registration.extension_granted_at else None,
        "verification_status": registration.verification_status,
        "information_request": (
            {
                "message": registration.information_request_message,
                "requested_at": registration.information_requested_at.isoformat()
                if registration.information_requested_at
                else None,
            }
            if registration.verification_status == Registration.VerificationStatus.MORE_INFORMATION_REQUESTED
            else None
        ),
        "decision_reason": registration.decision_reason if registration.status == RegistrationStatus.REJECTED else "",
        "decided_at": registration.decided_at.isoformat() if registration.decided_at else None,
        "cancelled_at": registration.cancelled_at.isoformat() if registration.cancelled_at else None,
        "can_cancel": registration.status
        in (
            RegistrationStatus.SUBMITTED,
            RegistrationStatus.SLOT_RESERVED,
            RegistrationStatus.UNDER_REVIEW,
            RegistrationStatus.APPROVED,
        ),
    }


def _applicant_avatar_url(user):
    from apps.accounts.services import avatar_url_for

    return avatar_url_for(user)


def _applicant_avatar_variant(user):
    from apps.accounts.services import avatar_variant_for

    return avatar_variant_for(user)


def admin_list_payload(registration: Registration) -> dict:
    return {
        "id": registration.pk,
        "event": _event_summary(registration.event),
        "applicant": {
            "id": registration.user_id,
            "username": registration.user.username,
            "full_name": registration.user.full_name,
            "first_name": registration.user.first_name,
            "last_name": registration.user.last_name,
            "email": registration.user.email,
            "phone_number": registration.user.phone_number,
            "avatar_url": _applicant_avatar_url(registration.user),
            "avatar_variant": _applicant_avatar_variant(registration.user),
        },
        "university": _university_payload(registration.university),
        "audience": registration.audience,
        "status": registration.status,
        "registration_number": registration.registration_number,
        "submitted_at": registration.submitted_at.isoformat(),
        "review_deadline_at": registration.review_deadline_at.isoformat() if registration.review_deadline_at else None,
        "extension_count": registration.extension_count,
        "verification_status": registration.verification_status,
        "decided_at": registration.decided_at.isoformat() if registration.decided_at else None,
    }


def verification_payload(verification: RegistrationVerification) -> dict:
    return {
        "id": verification.pk,
        "verification_type": verification.verification_type,
        "outcome": verification.outcome,
        "notes": verification.notes,
        "verifier": (
            {"id": verification.verifier_id, "full_name": verification.verifier.full_name}
            if verification.verifier_id and verification.verifier
            else None
        ),
        "created_at": verification.created_at.isoformat(),
    }


def admin_detail_payload(registration: Registration) -> dict:
    payload = admin_list_payload(registration)
    payload.update(
        {
            "college_id_document": (
                {
                    "original_name": registration.college_id_original_name,
                    "content_type": registration.college_id_content_type,
                    "size": registration.college_id_size,
                    "uploaded_at": (
                        registration.college_id_uploaded_at.isoformat()
                        if registration.college_id_uploaded_at
                        else None
                    ),
                    "download_url": f"/api/v1/admin/registrations/{registration.pk}/document/",
                }
                if registration.college_id_document
                else None
            ),
            "decision": registration.decision,
            "decision_reason": registration.decision_reason,
            "decided_by": (
                {"id": registration.decided_by_id, "full_name": registration.decided_by.full_name}
                if registration.decided_by_id and registration.decided_by
                else None
            ),
            "cancelled_at": registration.cancelled_at.isoformat() if registration.cancelled_at else None,
            "cancellation_reason": registration.cancellation_reason,
            "capacity_released": registration.capacity_released,
            "released_at": registration.released_at.isoformat() if registration.released_at else None,
            "release_reason": registration.release_reason,
            "extension_granted_at": registration.extension_granted_at.isoformat() if registration.extension_granted_at else None,
            "extension_reason": registration.extension_reason,
            "extended_by": (
                {"id": registration.extended_by_id, "full_name": registration.extended_by.full_name}
                if registration.extended_by_id and registration.extended_by
                else None
            ),
            "verification_status": registration.verification_status,
            "verified_at": registration.verified_at.isoformat() if registration.verified_at else None,
            "information_request": (
                {
                    "message": registration.information_request_message,
                    "requested_at": registration.information_requested_at.isoformat()
                    if registration.information_requested_at
                    else None,
                }
                if registration.information_request_message
                else None
            ),
            "verifications": [
                verification_payload(item) for item in registration.verifications.select_related("verifier").all()
            ],
            "transitions": [
                {
                    "id": item.pk,
                    "from_status": item.from_status,
                    "to_status": item.to_status,
                    "reason": item.reason,
                    "actor": (
                        {"id": item.actor_id, "full_name": item.actor.full_name}
                        if item.actor_id and item.actor
                        else None
                    ),
                    "created_at": item.created_at.isoformat(),
                }
                for item in registration.transitions.select_related("actor").all()
            ],
        }
    )
    return payload


# ---------------------------------------------------------------------------
# Public two-stage registration, college capacity and private identity proof
# ---------------------------------------------------------------------------

ALLOWED_COLLEGE_ID_EXTENSIONS = {"jpg", "jpeg", "png", "webp"}
ALLOWED_COLLEGE_ID_CONTENT_TYPES = {
    "image/jpeg",
    "image/png",
    "image/webp",
}
MAX_COLLEGE_ID_BYTES = 5 * 1024 * 1024


def event_contact_payload(event: Event) -> dict:
    name = (event.leadership_contact_name or "").strip()
    email = (event.leadership_contact_email or "").strip()
    phone = (event.leadership_contact_phone or "").strip()
    note = (event.leadership_contact_note or "").strip()
    return {
        "configured": bool(name or email or phone or note),
        "name": name,
        "email": email,
        "phone": phone,
        "note": note,
    }


def _detect_image_type(content: bytes) -> str | None:
    if content.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if content.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return "image/webp"
    return None


def validate_college_id_upload(uploaded_file) -> dict:
    import hashlib
    from pathlib import Path

    errors: list[str] = []
    if uploaded_file is None:
        errors.append("Upload a clear image of your college ID.")
    else:
        name = getattr(uploaded_file, "name", "") or ""
        extension = Path(name).suffix.lower().lstrip(".")
        size = int(getattr(uploaded_file, "size", 0) or 0)
        if size <= 0:
            errors.append("The uploaded college ID image is empty.")
        if size > MAX_COLLEGE_ID_BYTES:
            errors.append("The college ID image must be 5 MB or smaller.")
        if extension not in ALLOWED_COLLEGE_ID_EXTENSIONS:
            errors.append("Upload a JPG, JPEG, PNG or WebP image.")
        try:
            uploaded_file.seek(0)
            content = uploaded_file.read(MAX_COLLEGE_ID_BYTES + 1)
        except Exception:
            content = b""
        finally:
            try:
                uploaded_file.seek(0)
            except Exception:
                pass
        if len(content) > MAX_COLLEGE_ID_BYTES:
            if not errors:
                errors.append("The college ID image must be 5 MB or smaller.")
        detected = _detect_image_type(content)
        if detected is None:
            errors.append("The file is not a valid JPG, PNG or WebP image.")
        elif detected == "image/jpeg" and extension not in {"jpg", "jpeg"}:
            errors.append("The file extension does not match the image content.")
        elif detected == "image/png" and extension != "png":
            errors.append("The file extension does not match the image content.")
        elif detected == "image/webp" and extension != "webp":
            errors.append("The file extension does not match the image content.")
        if errors:
            raise _validation_error({"college_id_image": errors})
        return {
            "original_name": Path(name).name[:255],
            "content_type": detected,
            "size": size,
            "sha256": hashlib.sha256(content).hexdigest(),
            "extension": "jpg" if detected == "image/jpeg" else ("png" if detected == "image/png" else "webp"),
        }
    raise _validation_error({"college_id_image": errors})


def _remaining(limit, reserved) -> int | None:
    if limit is None:
        return None
    return max(0, int(limit) - int(reserved))


def allocation_option_payload(event: Event, allocation: UniversityAllocation, now=None) -> dict:
    now = now or timezone.now()
    registration_open = event.registration_window_open(now)
    university = allocation.university

    def option(kind: str) -> dict:
        if kind == Registration.Audience.COMPETITOR:
            allocation_limit = allocation.competitor_limit
            allocation_reserved = allocation.competitor_reserved
            event_limit = event.competitor_capacity
            event_reserved = event.competitor_reserved
        else:
            allocation_limit = allocation.guest_limit
            allocation_reserved = allocation.guest_reserved
            event_limit = event.guest_capacity
            event_reserved = event.guest_reserved
        remaining_values = [
            value
            for value in (
                _remaining(allocation_limit, allocation_reserved),
                _remaining(event_limit, event_reserved),
            )
            if value is not None
        ]
        remaining = min(remaining_values) if remaining_values else None
        unlimited = remaining is None
        if not registration_open:
            status = "REGISTRATION_CLOSED"
            available = False
        elif remaining is not None and remaining <= 0:
            status = "FULLY_BOOKED"
            available = False
        else:
            status = "AVAILABLE"
            available = True
        return {
            "type": kind,
            "label": "Challenger" if kind == Registration.Audience.COMPETITOR else "Guest",
            "remaining": remaining,
            "unlimited": unlimited,
            "available": available,
            "status": status,
            "available_label": (
                "Unlimited"
                if unlimited and available
                else ("Available" if available else ("Fully Booked" if registration_open else "Registration Closed"))
            ),
            "reason": (
                ""
                if available
                else (
                    "Registration is not open for this event."
                    if not registration_open
                    else "No Positions Available"
                )
            ),
        }

    challenger = option(Registration.Audience.COMPETITOR)
    guest = option(Registration.Audience.GUEST)
    return {
        "university": {
            "id": university.pk,
            "name": university.name,
            "short_name": university.short_name,
            "type": university.type,
            "is_unlisted": university.is_unlisted,
        },
        "challenger": challenger,
        "guest": guest,
        "competitor_available": challenger["available"],
        "guest_available": guest["available"],
        "both_full": bool(registration_open and not challenger["available"] and not guest["available"]),
        "registration_open": registration_open,
    }


def allocation_options_for_event(event: Event, *, now=None) -> dict:
    now = now or timezone.now()
    listed = University.objects.filter(active=True, is_unlisted=False)
    listed_ids = set(listed.values_list("id", flat=True))
    allocated_ids = set(
        UniversityAllocation.objects.filter(event=event, university_id__in=listed_ids).values_list(
            "university_id", flat=True
        )
    )
    for university in listed:
        if university.pk not in allocated_ids:
            _ensure_allocation(event, university)
    allocations = (
        UniversityAllocation.objects.filter(event=event, university__in=listed)
        .select_related("university")
        .order_by("university__name")
    )
    return {
        "event": {
            "id": event.pk,
            "slug": event.slug,
            "name": event.name,
            "state": event.state,
            "starts_at": event.starts_at.isoformat() if event.starts_at else None,
            "ends_at": event.ends_at.isoformat() if event.ends_at else None,
            "registration_open": event.registration_window_open(now),
            "registration_message": event.registration_window_reason(now),
        },
        "universities": [allocation_option_payload(event, item, now) for item in allocations],
        "contact": event_contact_payload(event),
    }
