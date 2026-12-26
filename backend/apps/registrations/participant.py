"""Separate Challenger and Guest dashboard payloads, onboarding and public standings."""

from django.utils import timezone

from apps.accounts.models import User
from apps.events.models import Event
from apps.notifications import services as notification_services
from apps.registrations.models import Registration, RegistrationStatus
from common.policy import (
    account_can_participate,
    active_account_statuses,
    approved_registration_statuses,
    development_mode,
    ensure_participant_access,
    event_is_playable,
    registration_is_approved,
)


def participant_role(user: User) -> str:
    if development_mode():
        # Development testing gives every participant account the full
        # challenger experience regardless of how the account was created.
        return "CHALLENGER"
    return "GUEST" if user.account_category == User.AccountCategory.GUEST else "CHALLENGER"


def primary_registration(user):
    if development_mode():
        ensure_participant_access(user)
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
        "scoreboard_freeze_enabled": event.scoreboard_freeze_enabled,
        "first_blood_bonus_points": event.first_blood_bonus_points,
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
    """Public standings use usernames only. Opted-out participants and frozen live views are hidden."""
    if event is None:
        return []
    if event.scoreboard_freeze_enabled and event.results_published_at is None:
        return []
    from apps.scoring import services as scoring_services

    return scoring_services.leaderboard(event, public=True, limit=limit)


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
    approved_total = 0
    public_event = _event_payload(event) if event else None
    scoring_payload = {"results": [], "activity": [], "first_bloods": [], "frozen": False}
    if event is not None:
        from apps.scoring import services as scoring_services

        approved_total = scoring_services.eligible_competitor_registrations(event).count()
        scoring_payload = scoring_services.public_results_payload(event)
    standings = scoring_payload["results"]
    return {
        "event": public_event,
        "results": standings,
        "leaderboard": {"results": standings, "count": len(standings)},
        "activity": scoring_payload["activity"],
        "first_bloods": scoring_payload["first_bloods"],
        "scoreboard_frozen": scoring_payload["frozen"],
        "stats": {
            "approved_participants": approved_total,
            "listed_participants": len(standings),
            "hidden_participants": max(0, approved_total - len(standings)),
        },
    }


def _competition_status(event: Event | None, now) -> str:
    if event and event.state == Event.State.COMPLETED:
        return "COMPLETED"
    if event and event_is_playable(event):
        return "ACTIVE"
    if event and event.starts_at and event.starts_at > now:
        return "UPCOMING"
    return "NOT_STARTED"


def _competition_entry(user: User, registration: Registration) -> dict:
    event = registration.event
    approved = bool(
        registration_is_approved(registration) and account_can_participate(user)
    )
    now = timezone.now()
    active = event_is_playable(event)
    return {
        "event": _event_payload(event),
        "registration": _registration_payload(registration),
        "approved": approved,
        "competition_status": _competition_status(event, now),
        "competition_active": active,
        "countdown_target": (
            event.starts_at.isoformat()
            if event.starts_at and event.starts_at > now and not active
            else None
        ),
        "workspace_url": f"/events/{event.slug}/workspace",
    }


def workspace_payload(user: User, slug: str) -> dict:
    from apps.announcements.models import Announcement
    from apps.announcements import services as announcement_services
    from apps.challenges.models import Challenge
    from apps.registrations.models import Registration as RegistrationModel
    from apps.scoring import services as scoring_services
    from apps.submissions.models import Solve
    from apps.submissions import services as submission_services

    event = Event.objects.filter(slug=slug).exclude(state=Event.State.DRAFT).first()
    if event is None:
        from common.exceptions import ApiError

        raise ApiError("NOT_FOUND", "Event not found.", 404)
    ensure_participant_access(user, event=event)
    registration = (
        RegistrationModel.objects.filter(event=event, user=user)
        .select_related("event", "university")
        .order_by("-submitted_at", "-id")
        .first()
    )
    role = participant_role(user)
    approved = bool(
        registration is not None
        and registration_is_approved(registration)
        and account_can_participate(user)
    )
    now = timezone.now()
    competition_active = event_is_playable(event)
    competition_status = _competition_status(event, now)
    scoring_payload = scoring_services.public_results_payload(event)
    standings = scoring_payload["results"]
    my_standing = next((row for row in standings if row.get("username") == user.username), None)

    challenge_items: list[dict] = []
    challenge_metadata: list[dict] = []
    released_total = 0
    if event_is_playable(event) or event.state == Event.State.COMPLETED:
        released_total = sum(
            1
            for challenge in Challenge.objects.filter(event=event, state=Challenge.State.PUBLISHED)
            if challenge.is_released
        )
        challenge_metadata = [
            {
                "id": challenge.pk,
                "title": challenge.title,
                "category": challenge.category,
                "difficulty": challenge.difficulty,
            }
            for challenge in Challenge.objects.filter(event=event, state=Challenge.State.PUBLISHED)
            if challenge.is_released
        ]

    if role == "GUEST":
        challenge_available = False
        if approved:
            challenge_message = "Guest accounts can view released challenge metadata only. Challenge details and flag submission need an approved Challenger registration."
        else:
            challenge_message = "Challenge metadata becomes available after your Guest registration is approved."
        if not approved:
            challenge_metadata = []
    elif not approved:
        challenge_available = False
        challenge_metadata = []
        if registration is None:
            challenge_message = "Join this competition and receive approval to access challenges."
        elif registration.status == RegistrationStatus.REJECTED:
            challenge_message = "Your application was not approved. Challenges are not available for this registration."
        elif registration.status in (RegistrationStatus.CANCELLED, RegistrationStatus.EXPIRED):
            challenge_message = "This registration is no longer active. Challenges are not available."
        else:
            challenge_message = "Challenges become available after your registration is approved."
    elif not competition_active:
        challenge_available = False
        challenge_message = (
            "The challenges will become available when the competition begins."
            if event.state not in (Event.State.COMPLETED, Event.State.ARCHIVED)
            else "The competition has ended. Challenges are closed."
        )
    else:
        from apps.challenges import services as challenge_services

        _, released = challenge_services.released_challenges_for_user(user, event=event)
        challenge_items = [
            challenge_services.competitor_challenge_payload(challenge, user) for challenge in released
        ]
        challenge_available = True
        challenge_message = "Challenges are now available."

    progress = None
    submission_history: list[dict] = []
    if approved and role == "CHALLENGER":
        solve_count = Solve.objects.filter(event=event, user=user).count()
        progress = {
            "released_challenges": released_total,
            "solved_challenges": solve_count,
            "total_score": scoring_services.ledger_total(event.pk, user.pk),
        }
        submission_history = [
            submission_services.submission_payload(item)
            for item in submission_services.my_submission_history(user, event=event)[:100]
        ]

    announcements = [
        announcement_services.announcement_payload(item)
        for item in announcement_services.visible_announcements(event, user)
        if item.status == Announcement.Status.PUBLISHED
    ]

    workspace_message = (
        "Compete, submit flags and track your progress."
        if approved and role == "CHALLENGER" and competition_active
        else "Your competition workspace is ready."
        if approved
        else "This workspace opens after your registration is approved."
    )
    return {
        "event": _event_payload(event),
        "role": role,
        "username": user.username,
        "workspace_access": approved,
        "workspace_message": workspace_message,
        "registration": _registration_payload(registration),
        "approved": approved,
        "competition_status": competition_status,
        "competition_active": competition_active,
        "countdown_target": (
            event.starts_at.isoformat()
            if event.starts_at and event.starts_at > now and not competition_active
            else None
        ),
        "challenges": {
            "available": challenge_available,
            "message": challenge_message,
            "items": challenge_items,
            "metadata": challenge_metadata,
            "released_count": released_total,
        },
        "progress": progress,
        "leaderboard": {
            "results": standings,
            "count": len(standings),
            "frozen": scoring_payload["frozen"],
        },
        "activity": scoring_payload["activity"],
        "first_bloods": scoring_payload["first_bloods"],
        "my_standing": my_standing,
        "submission_history": submission_history,
        "announcements": announcements,
        "stats": {
            "approved_participants": scoring_services.eligible_competitor_registrations(event).count(),
            "listed_participants": len(standings),
        },
    }


def _approved_event_count(event: Event) -> int:
    from apps.scoring import services as scoring_services

    return scoring_services.eligible_competitor_registrations(event).count()


def leaderboard_payload(user: User, event_slug: str | None = None) -> dict:
    """Authenticated participant leaderboard built from authoritative public standings."""
    from apps.events.models import Event
    from apps.scoring import services as scoring_services
    from common.exceptions import ApiError

    event = None
    if event_slug:
        event = Event.objects.filter(slug=event_slug).exclude(state__in=[Event.State.DRAFT, Event.State.ARCHIVED]).first()
        if event is None:
            raise ApiError("NOT_FOUND", "Event not found.", 404)
    else:
        registration = primary_registration(user)
        if registration is not None:
            event = registration.event
        if event is None:
            event = (
                Event.objects.exclude(state__in=[Event.State.DRAFT, Event.State.ARCHIVED])
                .order_by("-starts_at", "-id")
                .first()
            )
    now = timezone.now()
    if event is None:
        return {
            "event": None,
            "competition_status": "NOT_STARTED",
            "competition_active": False,
            "frozen": False,
            "leaderboard": {"results": [], "count": 0},
            "my_standing": None,
            "hidden_from_standings": bool(user.public_listing_opt_out),
            "stats": {"approved_participants": 0, "listed_participants": 0},
            "ranking_rule": "Score, then solved challenges, then the earliest time the final score was reached, then registration order.",
        }

    scoring_payload = scoring_services.public_results_payload(event)
    standings = scoring_payload["results"]
    my_standing = next((row for row in standings if row.get("username") == user.username), None)
    return {
        "event": _event_payload(event),
        "competition_status": _competition_status(event, now),
        "competition_active": event_is_playable(event),
        "frozen": scoring_payload["frozen"],
        "leaderboard": {"results": standings, "count": len(standings)},
        "my_standing": my_standing,
        "hidden_from_standings": bool(user.public_listing_opt_out),
        "stats": {
            "approved_participants": _approved_event_count(event),
            "listed_participants": len(standings),
        },
        "ranking_rule": "Score, then solved challenges, then the earliest time the final score was reached, then registration order.",
    }


def challenge_results_payload(user: User, challenge_id: int) -> dict:
    """Public solve results for one challenge, for approved participants only."""
    from apps.challenges.models import Challenge
    from apps.events.models import Event
    from apps.submissions.models import Solve
    from common.exceptions import ApiError

    challenge = Challenge.objects.select_related("event").filter(pk=challenge_id).first()
    if challenge is None:
        raise ApiError("NOT_FOUND", "Challenge not found.", 404)
    event = challenge.event
    ensure_participant_access(user, event=event)
    approved = Registration.objects.filter(
        event=event,
        user=user,
        status__in=approved_registration_statuses(),
    ).exists()
    if not approved or not account_can_participate(user):
        raise ApiError("FORBIDDEN", "Your registration must be approved to view challenge results.", 403)
    if not event_is_playable(event) and event.state != Event.State.COMPLETED:
        raise ApiError("COMPETITION_NOT_ACTIVE", "The competition is not active.", 409)
    if challenge.state != Challenge.State.PUBLISHED or not challenge.is_released:
        raise ApiError("NOT_FOUND", "Challenge not found.", 404)

    frozen = bool(event.scoreboard_freeze_enabled and event.results_published_at is None)
    results: list[dict] = []
    if not frozen:
        solves = (
            Solve.objects.filter(
                event=event,
                challenge=challenge,
                user__account_status__in=active_account_statuses(),
                user__public_listing_opt_out=False,
            )
            .select_related("user", "user__university", "registration__university")
            .order_by("solved_at", "id")
        )
        for index, solve in enumerate(solves, start=1):
            university = solve.user.university or (
                solve.registration.university
                if solve.registration_id and solve.registration
                else None
            )
            results.append(
                {
                    "rank": index,
                    "username": solve.user.username,
                    "university": (
                        {"name": university.name, "short_name": university.short_name}
                        if university is not None
                        else None
                    ),
                    "points": solve.awarded_points,
                    "solved_at": solve.solved_at.isoformat(),
                    "first_blood": solve.is_first_blood,
                }
            )
    return {
        "challenge": {
            "id": challenge.pk,
            "title": challenge.title,
            "category": challenge.category,
            "difficulty": challenge.difficulty,
        },
        "frozen": frozen,
        "results": results,
        "count": len(results),
        "message": (
            "The live scoreboard is frozen. Results appear after the organisers publish them."
            if frozen
            else ""
        ),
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
        and registration_is_approved(registration)
        and account_can_participate(user)
    )
    competition_active = bool(event and event_is_playable(event))
    starts_at = event.starts_at if event else None
    countdown_target = (
        starts_at.isoformat()
        if starts_at and starts_at > now and not competition_active
        else None
    )
    competition_status = _competition_status(event, now)
    scoreboard_frozen = bool(event and event.scoreboard_freeze_enabled and event.results_published_at is None)
    all_standings = public_standings(event)
    my_standing = next((row for row in all_standings if row.get("username") == user.username), None)
    registrations = list(
        Registration.objects.filter(user=user)
        .select_related("event", "university")
        .order_by("-submitted_at", "-id")
    )

    onboarding_field = (
        "onboarding_guest_completed_at"
        if role == "GUEST"
        else "onboarding_challenger_completed_at"
    )
    onboarding_completed = bool(getattr(user, onboarding_field))
    university = user.university
    from apps.announcements import services as announcement_services

    official_announcements = []
    if event is not None:
        official_announcements = [
            announcement_services.announcement_payload(item)
            for item in announcement_services.visible_announcements(event, user)[:5]
        ]

    from apps.accounts.services import avatar_url_for

    base = {
        "role": role,
        "username": user.username,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "full_name": user.full_name,
        "email": user.email,
        "phone_number": user.phone_number,
        "gender": user.gender,
        "avatar_url": avatar_url_for(user),
        "account_status": user.account_status,
        "public_listing_opt_out": user.public_listing_opt_out,
        "university": (
            {
                "id": university.pk,
                "name": university.name,
                "short_name": university.short_name,
                "is_unlisted": university.is_unlisted,
            }
            if university
            else None
        ),
        "event": _event_payload(event),
        "registration": _registration_payload(registration),
        "competitions": [_competition_entry(user, item) for item in registrations],
        "approved": approved,
        "competition_status": competition_status,
        "competition_active": competition_active,
        "countdown_target": countdown_target,
        "leaderboard": {
            "results": all_standings[:10],
            "count": len(all_standings),
            "frozen": scoreboard_frozen,
        },
        "my_standing": my_standing,
        "hidden_from_standings": bool(user.public_listing_opt_out),
        "announcements": _notifications_payload(user),
        "official_announcements": official_announcements,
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
            "available": bool(approved),
            "message": (
                "Your competition ticket is ready in Tickets."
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
    challenge_items = []
    solve_history = []
    performance = None
    if approved and event is not None and role == "CHALLENGER":
        from apps.submissions import services as submission_services
        from apps.challenges.models import Challenge
        from apps.scoring import services as scoring_services
        from apps.submissions.models import Solve

        solve_history = [
            submission_services.submission_payload(item)
            for item in submission_services.my_submission_history(user, event=event)[:20]
        ]
        if competition_active or event.state in (Event.State.COMPLETED, Event.State.FROZEN):
            if not scoreboard_frozen:
                released_total = sum(
                    1
                    for challenge in Challenge.objects.filter(event=event, state=Challenge.State.PUBLISHED)
                    if challenge.is_released
                )
                performance = {
                    "score": scoring_services.ledger_total(event.pk, user.pk),
                    "solved": Solve.objects.filter(event=event, user=user).count(),
                    "released": released_total,
                }
    if challenges_available and event is not None:
        from apps.challenges import services as challenge_services

        try:
            _, released = challenge_services.released_challenges_for_user(user, event=event)
            challenge_items = [challenge_services.competitor_challenge_payload(item, user) for item in released]
        except Exception:
            challenge_items = []
    base.update(
        {
            "dashboard_message": dashboard_message,
            "challenges": {
                "available": challenges_available,
                "message": challenge_message,
                "items": challenge_items,
            },
            "performance": performance,
            "solve_history": solve_history,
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
