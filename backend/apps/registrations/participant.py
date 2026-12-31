"""Separate Challenger and Guest dashboard payloads, onboarding and public standings."""

from collections import Counter
from copy import deepcopy

from django.db import transaction
from django.utils import timezone

from apps.accounts.models import User
from apps.events.models import Event
from apps.notifications import services as notification_services
from apps.registrations.models import Registration, RegistrationStatus
from common.policy import (
    account_can_participate,
    active_account_statuses,
    challenges_available,
    development_mode,
    ensure_participant_access,
    event_is_playable,
    registration_can_view_challenge_results,
    registration_is_approved,
    registration_permits_challenge_access,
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
    # Challenge participation does not wait for administrator approval: a
    # completed competitor registration (pending review included) is enough.
    challenge_access = bool(
        registration_permits_challenge_access(registration) and account_can_participate(user)
    )
    now = timezone.now()
    active = event_is_playable(event)
    return {
        "event": _event_payload(event),
        "registration": _registration_payload(registration),
        "approved": approved,
        "challenge_access": challenge_access,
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
    # Challenge participation does not wait for administrator approval: a
    # completed competitor registration (pending review included) is enough.
    challenge_access = bool(
        role == "CHALLENGER"
        and registration is not None
        and registration_permits_challenge_access(registration)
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
    if challenges_available(event):
        released_rows = [
            challenge
            for challenge in Challenge.objects.filter(
                event=event, state=Challenge.State.PUBLISHED
            ).select_related("category")
            if challenge.is_released
        ]
        released_total = len(released_rows)
        challenge_metadata = [
            {
                "id": challenge.pk,
                "title": challenge.title,
                "category": challenge.category.name,
                "category_slug": challenge.category.slug,
                "difficulty": challenge.difficulty,
            }
            for challenge in released_rows
        ]

    if role == "GUEST":
        challenge_available = False
        if approved:
            challenge_message = "Guest accounts can view released challenge metadata only. Challenge details and flag submission need a Challenger registration."
        else:
            challenge_message = "Challenge metadata becomes available after your Guest registration is approved."
        if not approved:
            challenge_metadata = []
    elif not challenge_access:
        challenge_available = False
        challenge_metadata = []
        if registration is None:
            challenge_message = "Join this competition with a challenger registration to access challenges."
        elif registration.status == RegistrationStatus.REJECTED:
            challenge_message = "Your application was not approved. Challenges are not available for this registration."
        elif registration.status in (RegistrationStatus.CANCELLED, RegistrationStatus.EXPIRED):
            challenge_message = "This registration is no longer active. Challenges are not available."
        else:
            challenge_message = "Challenges need an active competitor registration for this competition."
    elif not challenges_available(event):
        challenge_available = False
        challenge_message = "Challenges are not available for this event."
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
    if challenge_access:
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

    if challenge_access and challenges_available(event):
        workspace_message = "Compete, submit flags and track your progress."
    elif role == "GUEST" and not approved:
        workspace_message = "This workspace opens after your guest registration is approved."
    elif approved or challenge_access:
        workspace_message = "Your competition workspace is ready."
    else:
        workspace_message = "This workspace opens once you have an active challenger registration."
    return {
        "event": _event_payload(event),
        "role": role,
        "username": user.username,
        "workspace_access": bool(approved or challenge_access),
        "workspace_message": workspace_message,
        "registration": _registration_payload(registration),
        "approved": approved,
        "challenge_access": challenge_access,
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
    """Public solve results for one challenge, for eligible participants only."""
    from apps.challenges.models import Challenge
    from apps.events.models import Event
    from apps.submissions.models import Solve
    from common.exceptions import ApiError

    challenge = Challenge.objects.select_related("event", "category").filter(pk=challenge_id).first()
    if challenge is None:
        raise ApiError("NOT_FOUND", "Challenge not found.", 404)
    event = challenge.event
    ensure_participant_access(user, event=event)
    registration = (
        Registration.objects.filter(event=event, user=user)
        .select_related("event", "university")
        .order_by("-submitted_at", "-id")
        .first()
    )
    # Challenge results stay visible to approved guests and to competitors
    # whose registration permits challenge access (pending review included).
    if registration is None or not registration_can_view_challenge_results(registration) or not account_can_participate(user):
        raise ApiError("FORBIDDEN", "You need an active registration for this competition to view challenge results.", 403)
    from common.policy import challenges_available

    if not challenges_available(event):
        raise ApiError("COMPETITION_NOT_ACTIVE", "Challenges are not available for this event.", 409)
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
            from apps.accounts.services import avatar_url_for, avatar_variant_for

            results.append(
                {
                    "rank": index,
                    "username": solve.user.username,
                    "avatar_url": avatar_url_for(solve.user),
                    "avatar_variant": avatar_variant_for(solve.user),
                    "university": (
                        {"name": university.name, "short_name": university.short_name}
                        if university is not None
                        else None
                    ),
                    "points": solve.awarded_points,
                    "solved_at": solve.solved_at.isoformat(),
                    "started_at": solve.started_at.isoformat() if solve.started_at else None,
                    "time_spent_seconds": solve.time_spent_seconds,
                    "first_blood": solve.is_first_blood,
                }
            )
    return {
        "challenge": {
            "id": challenge.pk,
            "title": challenge.title,
            "category": challenge.category.name,
            "category_slug": challenge.category.slug,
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
    queryset = notification_services.notifications_for_user(user)[:6]
    return [notification_services.notification_payload(item) for item in queryset]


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
    # Challenge participation does not wait for administrator approval: a
    # completed competitor registration (pending review included) is enough.
    challenge_access = bool(
        role == "CHALLENGER"
        and registration
        and registration_permits_challenge_access(registration)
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

    from apps.accounts.services import avatar_url_for, avatar_variant_for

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
        "avatar_variant": avatar_variant_for(user),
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
        "challenge_access": challenge_access,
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
    catalogue_available = bool(challenge_access and challenges_available(event))
    if not challenge_access:
        challenge_message = "Challenges become available once you have an active challenger registration."
    elif not challenges_available(event):
        challenge_message = "Challenges are not available for this event."
    else:
        challenge_message = "Challenges are now available."
    if challenge_access and challenges_available(event):
        dashboard_message = "Compete, submit flags and track your progress."
    elif challenge_access:
        dashboard_message = "Your competition workspace is ready."
    elif registration is None:
        dashboard_message = "Register for the competition to start competing."
    else:
        dashboard_message = (
            "Challenges and competition privileges need an active challenger registration. "
            "Check your application status for details."
        )
    challenge_items = []
    solve_history = []
    performance = None
    recommended_challenges = []
    new_challenges = []
    activity = []
    if challenge_access and event is not None and role == "CHALLENGER":
        from datetime import timedelta

        from apps.announcements.models import Announcement
        from apps.challenges import services as challenge_services
        from apps.challenges.models import Challenge
        from apps.progression import services as progression_services
        from apps.progression.models import ProgressAward
        from apps.registrations import dashboard_insights
        from apps.scoring import services as scoring_services
        from apps.scoring.models import ScoreLedger
        from apps.submissions import services as submission_services
        from apps.submissions.models import Solve, Submission

        solve_records = list(
            Solve.objects.filter(event=event, user=user)
            .select_related("challenge__category")
            .order_by("solved_at", "id")
        )
        submission_records = list(
            Submission.objects.filter(event=event, user=user)
            .select_related("challenge__category")
            .order_by("-created_at", "-id")
        )
        solve_history = [
            submission_services.submission_payload(item)
            for item in submission_services.my_submission_history(user, event=event)[:20]
        ]
        progress_awards = list(
            ProgressAward.objects.filter(event=event, user=user).order_by("created_at", "id")
        )
        activity = dashboard_insights.activity_payload(
            solves=solve_records, submissions=submission_records[:40], awards=progress_awards
        )
        if catalogue_available:
            try:
                _, released = challenge_services.released_challenges_for_user(user, event=event)
            except Exception:
                released = []
            released = list(released)
            published_overrides = {
                int(item.dedupe_key.rsplit(":", 1)[-1]): item.published_at
                for item in Announcement.objects.filter(
                    event=event, dedupe_key__startswith="challenge-published:"
                ).only("dedupe_key", "published_at")
                if item.published_at and item.dedupe_key.rsplit(":", 1)[-1].isdigit()
            }
            now = timezone.now()
            challenge_items = []
            for challenge in released:
                item = challenge_services.competitor_challenge_payload(challenge, user)
                published_at = published_overrides.get(challenge.pk) or challenge.created_at
                item["published_at"] = published_at.isoformat() if published_at else None
                item["is_new"] = bool(published_at and now - published_at <= timedelta(days=7))
                challenge_items.append(item)
            payload_by_id = {item["id"]: item for item in challenge_items}
            new_challenges = sorted(
                challenge_items,
                key=lambda item: (item.get("published_at") or "", item["id"]),
                reverse=True,
            )

            result_counts = Counter(item.result for item in submission_records)
            solved_ids = {solve.challenge_id for solve in solve_records}
            progression = progression_services.progression_payload(event.pk, user.pk)
            if scoreboard_frozen:
                position = None
                position_reason = "FROZEN"
            elif user.public_listing_opt_out:
                position = None
                position_reason = "HIDDEN"
            elif my_standing is not None:
                position = my_standing.get("rank")
                position_reason = None
            else:
                position = None
                position_reason = "UNAVAILABLE"

            recent_points = [
                {
                    "id": entry.pk,
                    "points": entry.points,
                    "entry_type": entry.entry_type,
                    "reason": entry.reason,
                    "created_at": entry.created_at.isoformat(),
                }
                for entry in ScoreLedger.objects.filter(event=event, user=user).order_by("-created_at", "-id")[:10]
            ]
            performance = {
                "score": scoring_services.ledger_total(event.pk, user.pk),
                "solved": len(solve_records),
                "released": len(released),
                "attempts": len(submission_records),
                "correct_submissions": result_counts.get(Submission.Result.CORRECT, 0),
                "incorrect_submissions": result_counts.get(Submission.Result.INCORRECT, 0),
                "duplicate_submissions": result_counts.get(Submission.Result.DUPLICATE, 0),
                "not_accepted_submissions": result_counts.get(Submission.Result.NOT_ACCEPTED, 0),
                "first_bloods": sum(1 for solve in solve_records if solve.is_first_blood),
                "position": position,
                "position_available": position is not None,
                "position_reason": position_reason,
                "progression": progression,
                "insights": dashboard_insights.insights_payload(
                    released=released,
                    solves=solve_records,
                    recent_points=recent_points,
                ),
            }
            solved_categories = {solve.challenge.category.name for solve in solve_records}
            attempted_ids = {
                item.challenge_id
                for item in submission_records
                if item.result in (Submission.Result.INCORRECT, Submission.Result.NOT_ACCEPTED)
            }
            attempted_categories = {item.challenge.category.name for item in submission_records}
            picks = dashboard_insights.recommend_challenges(
                released=released,
                solved_ids=solved_ids,
                attempted_ids=attempted_ids,
                solved_categories=solved_categories,
                attempted_categories=attempted_categories,
                level=progression["level"],
            )
            recommended_challenges = [
                {**payload_by_id[challenge.pk], "recommendation_reason": reason}
                for challenge, reason in picks
                if challenge.pk in payload_by_id
            ]
    base.update(
        {
            "dashboard_message": dashboard_message,
            "challenges": {
                "available": catalogue_available,
                "message": challenge_message,
                "items": challenge_items,
            },
            "performance": performance,
            "recommended_challenges": recommended_challenges,
            "new_challenges": new_challenges,
            "activity": activity,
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


def onboarding_tour_role(user: User) -> str:
    """Return the stable role key for the guided walkthrough."""
    if user.is_administrator:
        return "ADMIN"
    if user.account_category == User.AccountCategory.GUEST:
        return "GUEST"
    return "COMPETITOR"


def _tour_bucket(user: User, version: str) -> dict:
    tours = user.onboarding_tours if isinstance(user.onboarding_tours, dict) else {}
    role_map = tours.get(onboarding_tour_role(user))
    if not isinstance(role_map, dict):
        return {}
    bucket = role_map.get(version)
    return bucket if isinstance(bucket, dict) else {}


def _tour_payload(role: str, version: str, bucket: dict) -> dict:
    return {
        "role": role,
        "version": version,
        "completed": bool(bucket.get("completed", False)),
        "dismissed": bool(bucket.get("dismissed", False)),
        "started": bool(bucket.get("started", False)),
        "last_step": int(bucket.get("last_step", 0) or 0),
        "updated_at": bucket.get("updated_at"),
        "completed_at": bucket.get("completed_at"),
    }


def get_onboarding_tour_state(user: User, version: str = "1") -> dict:
    role = onboarding_tour_role(user)
    return _tour_payload(role, version, _tour_bucket(user, version))


def set_onboarding_tour_state(user: User, version: str, changes: dict) -> dict:
    """Update only the signed-in user's tour state for one role and version."""
    # Lock the owner's row so concurrent PATCH requests cannot overwrite each
    # other's tour progress or legacy onboarding flag.
    with transaction.atomic():
        locked = User.objects.select_for_update().get(pk=user.pk)
        role = onboarding_tour_role(locked)
        tours = deepcopy(locked.onboarding_tours) if isinstance(locked.onboarding_tours, dict) else {}
        role_map = tours.setdefault(role, {})
        if not isinstance(role_map, dict):
            role_map = {}
            tours[role] = role_map
        bucket = role_map.get(version)
        bucket = dict(bucket) if isinstance(bucket, dict) else {}
        now = timezone.now()

        if "last_step" in changes:
            bucket["last_step"] = max(0, int(changes["last_step"]))
        if "started" in changes:
            bucket["started"] = bool(changes["started"])
        if "dismissed" in changes:
            bucket["dismissed"] = bool(changes["dismissed"])
        if "completed" in changes:
            completed = bool(changes["completed"])
            bucket["completed"] = completed
            if completed:
                bucket["completed_at"] = now.isoformat()
                bucket["dismissed"] = False
                bucket["started"] = True
            else:
                bucket["completed_at"] = None
        bucket["updated_at"] = now.isoformat()
        role_map[version] = bucket
        locked.onboarding_tours = tours
        update_fields = ["onboarding_tours", "updated_at"]

        # Keep the legacy participant onboarding flags aligned with the tour.
        if role in ("COMPETITOR", "GUEST") and "completed" in changes:
            field = (
                "onboarding_guest_completed_at"
                if role == "GUEST"
                else "onboarding_challenger_completed_at"
            )
            setattr(locked, field, now if bucket.get("completed") else None)
            update_fields.append(field)

        locked.save(update_fields=update_fields)
        return _tour_payload(role, version, bucket)

