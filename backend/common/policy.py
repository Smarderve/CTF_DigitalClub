"""Environment access policy.

Development mode is controlled only by backend settings (environment variable
KIUT_DEVELOPMENT_MODE with safe defaults per settings module). It can never be
enabled by a request parameter or a frontend flag. Production forces it off.
"""

from django.conf import settings

# Every registration status a participant record can have.
ALL_REGISTRATION_STATUSES = [
    "SUBMITTED",
    "SLOT_RESERVED",
    "UNDER_REVIEW",
    "APPROVED",
    "REJECTED",
    "CANCELLED",
    "EXPIRED",
]


def development_mode() -> bool:
    return bool(getattr(settings, "DEVELOPMENT_MODE", False))


def account_can_participate(user) -> bool:
    if user is None or not getattr(user, "is_active", False):
        return False
    status = getattr(user, "account_status", "")
    return status in ("ACTIVE", "PENDING_VERIFICATION")


def registration_is_approved(registration) -> bool:
    """Access decision for a participant registration.

    Production only accepts APPROVED registrations. Development mode treats a
    completed registration (any stored status, including pending review) as
    usable because approval and email verification are separate production
    gates that must not block local testing.
    """
    if registration is None:
        return False
    if development_mode():
        return registration.status not in ("REJECTED", "CANCELLED", "EXPIRED")
    return registration.status == "APPROVED"


def approved_registration_statuses() -> list[str]:
    if development_mode():
        return [status for status in ALL_REGISTRATION_STATUSES if status not in ("REJECTED", "CANCELLED", "EXPIRED")]
    return ["APPROVED"]


def active_account_statuses() -> list[str]:
    return ["ACTIVE", "PENDING_VERIFICATION"]


def event_is_playable(event) -> bool:
    """True when participants may play the event under the active policy."""
    if event is None:
        return False
    if development_mode():
        # Local/dev testing is possible while the event is published or open for
        # registration. Draft and archived events stay hidden.
        return event.state not in ("DRAFT", "ARCHIVED")
    return event.state in ("ACTIVE", "FROZEN")


def challenges_available(event) -> bool:
    """Challenges are open as soon as the event is published.

    Challenge availability does not depend on the event start date, a countdown,
    or the event being moved to its ACTIVE state. Only draft and archived events
    hide their challenge catalogue.
    """
    if event is None:
        return False
    return event.state not in ("DRAFT", "ARCHIVED")


def event_is_visible(event) -> bool:
    return event is not None and event.state != "DRAFT"


def ensure_participant_access(user, *, event=None):
    """Development-only participant access repair.

    Guarantees that an authenticated participant account has a usable event
    registration and an active, email-verified account. In production this is
    a no-op (returns None) and the normal approval workflow applies.

    Existing records are never deleted: identity, username, profile,
    university, submissions, scores and tickets stay intact. A missing
    registration is created for the configured event; an existing registration
    in any status is accepted by the policy helpers.
    """
    if user is None or not getattr(user, "is_authenticated", False):
        return None
    from apps.accounts.models import User

    if user.account_category == User.AccountCategory.ADMINISTRATOR or getattr(user, "is_administrator", False):
        return None
    if not development_mode():
        return None

    from django.db import IntegrityError, transaction
    from django.utils import timezone

    from apps.events.models import Event
    from apps.registrations.models import Registration, RegistrationStatus
    from apps.universities.models import University

    now = timezone.now()
    update_fields: list[str] = []
    if not user.is_active:
        user.is_active = True
        update_fields.append("is_active")
    if user.account_status != User.AccountStatus.ACTIVE:
        user.account_status = User.AccountStatus.ACTIVE
        update_fields.append("account_status")
    if user.email_verified_at is None:
        user.email_verified_at = now
        update_fields.append("email_verified_at")
    if update_fields:
        user.save(update_fields=update_fields + ["updated_at"])

    queryset = (
        Registration.objects.filter(user=user)
        .select_related("event", "university")
        .order_by("-submitted_at", "-id")
    )
    if event is not None:
        queryset = queryset.filter(event=event)
    registration = queryset.first()
    if registration is not None:
        return registration

    target_event = event
    if target_event is None:
        slug = getattr(settings, "CONFIGURED_COMPETITION_SLUG", "kiut-cyber-competition")
        target_event = (
            Event.objects.filter(slug=slug).exclude(state__in=[Event.State.DRAFT, Event.State.ARCHIVED]).first()
        )
    if target_event is None:
        target_event = (
            Event.objects.exclude(state__in=[Event.State.DRAFT, Event.State.ARCHIVED])
            .order_by("-starts_at", "-id")
            .first()
        )
    if target_event is None:
        return None

    university = user.university or University.objects.filter(active=True).order_by("id").first()
    if university is None:
        return None
    audience = (
        Registration.Audience.GUEST
        if user.account_category == User.AccountCategory.GUEST
        else Registration.Audience.COMPETITOR
    )
    try:
        with transaction.atomic():
            registration = Registration.objects.create(
                event=target_event,
                user=user,
                university=university,
                audience=audience,
                status=RegistrationStatus.APPROVED,
                registration_number="",
                registration_number_normalized="",
                submitted_at=now,
                reservation_created_at=now,
                verification_status=Registration.VerificationStatus.VERIFIED,
                verified_at=now,
                decision=Registration.Decision.APPROVED,
                decided_at=now,
                decision_reason="Automatically registered in development mode.",
            )
    except IntegrityError:
        registration = (
            Registration.objects.filter(user=user, event=target_event)
            .select_related("event", "university")
            .order_by("-submitted_at", "-id")
            .first()
        )
    return registration
