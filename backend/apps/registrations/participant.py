"""Separate Challenger and Guest dashboard payloads, onboarding and public standings."""

from django.utils import timezone

from apps.accounts.models import User
from apps.events.models import Event
from apps.notifications import services as notification_services
from apps.registrations.models import Registration, RegistrationStatus


def participant_role(user: User) -> str:
    return "GUEST" if user.account_category == User.AccountCategory.GUEST else "CHALLENGER"


def primary_registration(user):
    return (
        Registration.objects.filter(user=user)
        .select_related("event", "university", "user")
        .order_by("-submitted_at", "-id")
        .first()
    )


def _event_payload(event: Event | None) -> dict | None:
    if event is None:
        return None
    return {
        "id": event.pk,
        "slug": event.slug,
        "name": event.name,
        "description": event.description,
        "rules_text": event.rules_text,
        "state": event.state,
        "timezone": event.timezone,
        "registration_opens_at": event.registration_opens_at.isoformat() if event.registration_opens_at else None,
        "registration_closes_at": event.registration_closes_at.isoformat() if event.registration_closes_at else None,
        "starts_at": event.starts_at.isoformat() if event.starts_at else None,
        "ends_at": event.ends_at.isoformat() if event.ends_at else None,
        "registration_open": event.registration_window_open(),
        "registration_message": event.registration_window_reason(),
    }


def _registration_payload(registration) -> dict | None:
    if registration is None:
        return None
    return {
        "id": registration.pk,
        "status": registration.status,
        "audience": registration.audience,
        "verification_status": registration.verification_status,
        "submitted_at": registration.submitted_at.isoformat() if registration.submitted_at else None,
        "review_deadline_at": registration.review_deadline_at.isoformat() if registration.review_deadline_at else None,
        "decision_reason": registration.decision_reason,
        "can_cancel": registration.status
        in (
            RegistrationStatus.SUBMITTED,
            RegistrationStatus.SLOT_RESERVED,
            RegistrationStatus.UNDER_REVIEW,
            RegistrationStatus.APPROVED,
        ),
    }


def public_standings(event: Event | None, *, limit: int | None = None) -> list[dict]:
    """Public standings use usernames only. Opted-out participants are excluded."""
    if event is None:
        return []
    queryset = (
        Registration.objects.filter(
            event=event,
            status=RegistrationStatus.APPROVED,
            user__account_status=User.AccountStatus.ACTIVE,
            user__public_listing_opt_out=False,
        )
        .select_related("user", "university")
        .order_by("user_id", "id")
    )
    if limit is not None:
        queryset = queryset[:limit]
    results = []
    for index, registration in enumerate(queryset, start=1):
        results.append(
            {
                "rank": index,
                "username": registration.user.username,
                "university": {
                    "name": registration.university.name,
                    "short_name": registration.university.short_name,
                },
                "points": 0,
                "solves": 0,
            }
        )
    return results


def public_competition_payload(event_slug: str | None = None) -> dict:
    event = None
    if event_slug:
        event = Event.objects.filter(slug=event_slug).first()
    if event is None:
        event = (
            Event.objects.exclude(state__in=[Event.State.DRAFT, Event.State.ARCHIVED])
            .order_by("-starts_at", "-id")
            .first()
        )
    standings = public_standings(event)
    approved_total = 0
    if event is not None:
        approved_total = Registration.objects.filter(
            event=event,
            status=RegistrationStatus.APPROVED,
            user__account_status=User.AccountStatus.ACTIVE,
        ).count()
    public_event = _event_payload(event) if event else None
    return {
        "event": public_event,
        "results": standings,
        "leaderboard": {"results": standings, "count": len(standings)},
        "activity": [],
        "first_bloods": [],
        "stats": {
            "approved_participants": approved_total,
            "listed_participants": len(standings),
            "hidden_participants": max(0, approved_total - len(standings)),
        },
    }


def _notifications_payload(user: User) -> list[dict]:
    queryset = notification_services.notifications_for_user(user)[:5]
    return [
        {
            "id": item.pk,
            "kind": item.kind,
            "title": item.title,
            "message": item.message,
            "created_at": item.created_at.isoformat(),
            "read": item.read_at is not None,
        }
        for item in queryset
    ]


def dashboard_payload(user: User) -> dict:
    now = timezone.now()
    role = participant_role(user)
    registration = primary_registration(user)
    event = registration.event if registration else (
        Event.objects.exclude(state__in=[Event.State.DRAFT, Event.State.ARCHIVED])
        .order_by("-starts_at", "-id")
        .first()
    )
    approved = bool(
        registration
        and registration.status == RegistrationStatus.APPROVED
        and user.account_status == User.AccountStatus.ACTIVE
    )
    competition_active = bool(
        event and event.state in (Event.State.ACTIVE, Event.State.FROZEN)
    )
    starts_at = event.starts_at if event else None
    countdown_target = (
        starts_at.isoformat()
        if starts_at and starts_at > now and not competition_active
        else None
    )
    if competition_active:
        competition_status = "ACTIVE"
    elif event and event.state == Event.State.COMPLETED:
        competition_status = "COMPLETED"
    elif starts_at and starts_at > now:
        competition_status = "UPCOMING"
    else:
        competition_status = "NOT_STARTED"

    onboarding_field = (
        "onboarding_guest_completed_at"
        if role == "GUEST"
        else "onboarding_challenger_completed_at"
    )
    onboarding_completed = bool(getattr(user, onboarding_field))
    university = user.university
    base = {
        "role": role,
        "username": user.username,
        "full_name": user.full_name,
        "account_status": user.account_status,
        "public_listing_opt_out": user.public_listing_opt_out,
        "university": (
            {
                "id": university.pk,
                "name": university.name,
                "short_name": university.short_name,
            }
            if university
            else None
        ),
        "event": _event_payload(event),
        "registration": _registration_payload(registration),
        "approved": approved,
        "competition_status": competition_status,
        "competition_active": competition_active,
        "countdown_target": countdown_target,
        "leaderboard": {
            "results": public_standings(event, limit=10),
            "count": len(public_standings(event)),
        },
        "announcements": _notifications_payload(user),
        "onboarding": {
            "role": role,
            "completed": onboarding_completed,
            "completed_at": (
                getattr(user, onboarding_field).isoformat()
                if getattr(user, onboarding_field)
                else None
            ),
        },
        "ticket": {
            "available": approved,
            "message": (
                "Your competition ticket is ready in your participant area."
                if approved
                else "Your ticket becomes available after your registration is approved."
            ),
        },
    }

    if role == "GUEST":
        base["dashboard_message"] = "Follow the competition live from your guest dashboard."
        return base

    # Challenger-only fields. Guests never receive challenge content.
    challenges_available = bool(approved and competition_active)
    if not approved:
        challenge_message = "Challenges become available after your registration is approved."
    elif not competition_active:
        challenge_message = (
            "The challenges will become available when the competition begins."
        )
    else:
        challenge_message = "Challenges are now available."
    if not approved:
        dashboard_message = (
            "Your registration is under review. Challenges and competition privileges "
            "become available after your application is approved."
        )
    elif not competition_active:
        dashboard_message = (
            "You're registered for the upcoming competition. Get ready for the challenge. "
            "The challenges will become available when the competition begins."
        )
    else:
        dashboard_message = "Compete, submit flags and track your progress."
    base.update(
        {
            "dashboard_message": dashboard_message,
            "challenges": {
                "available": challenges_available,
                "message": challenge_message,
                "items": [],
            },
            "solve_history": [],
            "certificate": {
                "available": False,
                "message": "Certificates will become available after the event is completed.",
            },
        }
    )
    return base


def set_onboarding_state(user: User, *, completed: bool) -> dict:
    field = (
        "onboarding_guest_completed_at"
        if participant_role(user) == "GUEST"
        else "onboarding_challenger_completed_at"
    )
    setattr(user, field, timezone.now() if completed else None)
    user.save(update_fields=[field, "updated_at"])
    return {
        "role": participant_role(user),
        "completed": completed,
        "completed_at": getattr(user, field).isoformat() if getattr(user, field) else None,
    }
