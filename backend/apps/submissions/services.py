"""Authoritative flag submission, rate limiting, solve and first-blood processing."""

import hashlib
import hmac
import logging
import threading
from datetime import timedelta

from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import F
from django.utils import timezone

from apps.accounts.models import User
from apps.audit import services as audit
from apps.challenges import services as challenge_services
from apps.challenges import timers as timer_services
from apps.challenges.models import Challenge
from apps.events.models import Event
from apps.notifications import live as live_notifications
from apps.progression import services as progression
from apps.scoring import services as scoring
from apps.scoring.models import ScoreLedger
from apps.submissions.models import Solve, Submission
from common.exceptions import ApiError
from common.policy import (
    challenge_access_registrations,
    challenges_available,
    development_mode,
    ensure_participant_access,
)

logger = logging.getLogger(__name__)


def _eligible_registration(user, *, event=None, require_active_event=True):
    """Resolve the registration that authorises flag submission.

    A completed competitor registration (pending review included) is enough;
    approval is not a prerequisite. Guests and rejected, cancelled or expired
    registrations stay excluded.
    """
    if user.account_category == User.AccountCategory.GUEST and not development_mode():
        raise ApiError("FORBIDDEN", "Guests cannot submit flags.", 403)
    ensure_participant_access(user, event=event)
    registration = (
        challenge_access_registrations(user, event=event)
        .order_by("-submitted_at", "-id")
        .first()
    )
    if registration is None:
        if event is not None:
            raise ApiError(
                "FORBIDDEN",
                "You need an active challenger registration for this competition before you can submit flags.",
                403,
            )
        raise ApiError(
            "FORBIDDEN",
            "You need an active challenger registration before you can submit flags.",
            403,
        )
    if require_active_event and not challenges_available(registration.event):
        raise ApiError("COMPETITION_NOT_ACTIVE", "Challenges are not available for this event.", 409)
    return registration


def _attempt_hash(flag: str) -> str:
    return hmac.new(settings.SECRET_KEY.encode(), (flag or "").encode(), hashlib.sha256).hexdigest()


_SUBMISSION_LOCKS: dict[tuple[int, int], threading.Lock] = {}
_SUBMISSION_LOCKS_GUARD = threading.Lock()


def _submission_lock(challenge_id: int, user_id: int) -> threading.Lock:
    """Serialize one participant's submissions for a challenge in this process.

    PostgreSQL uses SELECT ... FOR UPDATE for cross-process serialization. SQLite
    ignores that row lock, so the local process lock plus the database unique
    constraints keep concurrent submissions from scoring twice.
    """
    key = (int(challenge_id), int(user_id))
    with _SUBMISSION_LOCKS_GUARD:
        lock = _SUBMISSION_LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _SUBMISSION_LOCKS[key] = lock
        return lock


def _find_challenge(registration, challenge_id) -> Challenge:
    try:
        cid = int(challenge_id)
    except (TypeError, ValueError):
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"challenge_id": ["Enter a challenge id."]}})
    challenge = Challenge.objects.filter(pk=cid, event=registration.event).first()
    if challenge is None:
        raise ApiError("NOT_FOUND", "Challenge not found.", 404)
    if not challenge.is_released:
        raise ApiError("CHALLENGE_NOT_AVAILABLE", "This challenge is not released.", 404)
    return challenge


def _require_active_attempt_for_submission(user, challenge: Challenge, *, request=None) -> None:
    """Gate flag submission on a server-recorded active attempt.

    The submission endpoint must not accept flags for a challenge the participant
    has not explicitly started. This is the mechanism that prevents zero-second solves
    from downloading files and submitting flags without an official start.
    """
    from apps.challenges.models import ChallengeTimer
    from apps.challenges import timers as timer_services

    timer = ChallengeTimer.objects.filter(user=user, challenge=challenge).first()
    status = timer_services.timer_status(timer)
    if status == "NOT_STARTED":
        raise ApiError(
            "CHALLENGE_NOT_STARTED",
            "Start this challenge before submitting its flag. The solving clock is not running.",
            409,
        )
    if status == "COMPLETED":
        raise ApiError(
            "CHALLENGE_ALREADY_SOLVED",
            "This challenge has already been solved.",
            409,
        )
    if status == "PAUSED":
        raise ApiError(
            "CHALLENGE_PAUSED",
            "Resume the challenge timer before submitting a flag.",
            409,
        )


def submission_payload(submission: Submission) -> dict:
    return {
        "id": submission.pk,
        "challenge": {
            "id": submission.challenge_id,
            "title": submission.challenge.title,
            "category": submission.challenge.category.name,
        },
        "result": submission.result,
        "points_awarded": submission.points_awarded,
        "created_at": submission.created_at.isoformat(),
    }


def submit_flag(user, *, challenge_id, flag: str, request=None) -> dict:
    candidate = None
    try:
        cid = int(challenge_id)
    except (TypeError, ValueError):
        cid = None
    if cid is not None:
        candidate = Challenge.objects.select_related("event").filter(pk=cid).first()
    if candidate is not None:
        # Select the eligible registration for the challenge's own competition.
        registration = _eligible_registration(user, event=candidate.event)
        event = registration.event
        challenge = _find_challenge(registration, challenge_id)
    else:
        # Preserve the existing error order for invalid/missing challenge ids.
        registration = _eligible_registration(user)
        event = registration.event
        challenge = _find_challenge(registration, challenge_id)
    flag = flag if isinstance(flag, str) else ""
    if not flag.strip():
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"flag": ["Enter a flag."]}})
    now = timezone.now()
    window_start = now - timedelta(minutes=1)
    recent = Submission.objects.filter(user=user, created_at__gte=window_start).count()
    if recent >= settings.SUBMISSION_RATE_LIMIT_PER_MINUTE:
        audit.record(
            actor=user,
            action_code="submission.rate_limited",
            target_type="challenge",
            target_id=challenge.pk,
            event_id=event.pk,
            outcome="REFUSED",
            request=request,
        )
        raise ApiError("RATE_LIMITED", "Too many submissions. Wait a minute and try again.", 429)

    from apps.audit.services import client_ip, truncate_ip

    ip_value = truncate_ip(client_ip(request))
    attempt_hash = _attempt_hash(flag)

    # Serialise all submissions for one challenge in this process so two
    # different participants cannot both win First Blood on SQLite.
    submission_lock = _submission_lock(challenge.pk, 0)
    submission_lock.acquire()
    try:
        with transaction.atomic():
            locked = Challenge.objects.select_for_update().select_related("event").get(pk=challenge.pk)
            _require_active_attempt_for_submission(user, locked, request=request)
            already = Solve.objects.filter(challenge=locked, user=user).first()
            if already is not None:
                submission = Submission.objects.create(
                    event=event,
                    challenge=locked,
                    user=user,
                    registration=registration,
                    attempt_hash=attempt_hash,
                    result=Submission.Result.DUPLICATE,
                    points_awarded=0,
                    ip_truncated=ip_value,
                )
                return {
                    "result": Submission.Result.DUPLICATE,
                    "correct": False,
                    "duplicate": True,
                    "message": "You have already solved this challenge.",
                    "points_awarded": 0,
                    "first_blood": False,
                    "total_score": scoring.ledger_total(event.pk, user.pk),
                    "submission_id": submission.pk,
                }

            if not challenge_services.flag_matches(locked, flag):
                submission = Submission.objects.create(
                    event=event,
                    challenge=locked,
                    user=user,
                    registration=registration,
                    attempt_hash=attempt_hash,
                    result=Submission.Result.INCORRECT,
                    points_awarded=0,
                    ip_truncated=ip_value,
                )
                return {
                    "result": Submission.Result.INCORRECT,
                    "correct": False,
                    "duplicate": False,
                    "message": "Incorrect flag.",
                    "points_awarded": 0,
                    "first_blood": False,
                    "total_score": scoring.ledger_total(event.pk, user.pk),
                    "submission_id": submission.pk,
                }

            points, context = scoring.calculate_award(locked, locked.solve_count)
            is_first_blood = not Solve.objects.filter(challenge=locked, is_first_blood=True).exists()
            duration_seconds, solve_started_at = timer_services.complete_timer_for_solve(user, locked, now)
            submission = Submission.objects.create(
                event=event,
                challenge=locked,
                user=user,
                registration=registration,
                attempt_hash=attempt_hash,
                result=Submission.Result.CORRECT,
                points_awarded=points,
                ip_truncated=ip_value,
            )
            solve = Solve.objects.create(
                event=event,
                challenge=locked,
                user=user,
                registration=registration,
                awarded_points=points,
                scoring_mode=locked.points_mode,
                scoring_context=context,
                is_first_blood=is_first_blood,
                started_at=solve_started_at,
                time_spent_seconds=duration_seconds,
                solved_at=now,
            )
            locked.solve_count = locked.solve_count + 1
            update_fields = ["solve_count", "updated_at"]
            if is_first_blood:
                locked.first_blood_at = now
                locked.first_blood_user = user
                update_fields += ["first_blood_at", "first_blood_user"]
            locked.save(update_fields=update_fields)
            bonus_points = challenge_services.effective_first_blood_bonus(locked)
            bonus_awarded = bonus_points if is_first_blood and bonus_points > 0 else 0
            total_before = scoring.ledger_total(event.pk, user.pk)
            entry = ScoreLedger.objects.create(
                event=event,
                user=user,
                registration=registration,
                challenge=locked,
                submission=submission,
                entry_type=ScoreLedger.EntryType.SOLVE,
                points=points,
                score_after=total_before + points,
                scoring_context=context,
                reason="Valid flag submission",
                unique_key=f"solve:{locked.pk}:{user.pk}",
            )
            bonus_entry = None
            if bonus_awarded:
                bonus_entry = ScoreLedger.objects.create(
                    event=event,
                    user=user,
                    registration=registration,
                    challenge=locked,
                    submission=submission,
                    entry_type=ScoreLedger.EntryType.FIRST_BLOOD,
                    points=bonus_awarded,
                    score_after=total_before + points + bonus_awarded,
                    scoring_context={
                        "strategy_key": "first_blood",
                        "rule_version": scoring.RULE_VERSION,
                        "base_points": points,
                        "first_blood_bonus_points": bonus_awarded,
                        "solve_id": solve.pk,
                    },
                    reason="First blood bonus",
                    unique_key=f"first_blood:{locked.pk}",
                )
            progress_result = progression.award_for_solve(solve, request=request)
            try:
                with transaction.atomic():
                    live_notifications.announce_solve(
                        solve=solve,
                        challenge=locked,
                        event=event,
                        user=user,
                        is_first_blood=is_first_blood,
                        solve_count=locked.solve_count,
                    )
            except Exception:
                logger.exception("Could not create live challenge announcement")
            audit.record(
                actor=user,
                action_code="submission.correct",
                target_type="challenge",
                target_id=locked.pk,
                event_id=event.pk,
                request=request,
                after={
                    "submission_id": submission.pk,
                    "solve_id": solve.pk,
                    "points": points,
                    "first_blood": is_first_blood,
                    "first_blood_bonus": bonus_awarded,
                    "ledger_entry_id": entry.pk,
                    "first_blood_ledger_entry_id": bonus_entry.pk if bonus_entry else None,
                    "progression_award_id": progress_result["award"].pk,
                    "progression_xp_awarded": progress_result["xp_awarded"],
                },
            )
            return {
                "result": Submission.Result.CORRECT,
                "correct": True,
                "duplicate": False,
                "message": "Correct flag!",
                "points_awarded": points + bonus_awarded,
                "base_points": points,
                "first_blood": is_first_blood,
                "first_blood_bonus": bonus_awarded,
                "time_spent_seconds": duration_seconds,
                "total_score": total_before + points + bonus_awarded,
                "submission_id": submission.pk,
                "progression_xp_awarded": progress_result["xp_awarded"],
                "progression": progress_result["progression"],
            }

    except IntegrityError:
        if Solve.objects.filter(challenge=challenge, user=user).exists():
            submission = Submission.objects.create(
                event=event,
                challenge=challenge,
                user=user,
                registration=registration,
                attempt_hash=attempt_hash,
                result=Submission.Result.DUPLICATE,
                points_awarded=0,
                ip_truncated=ip_value,
            )
            return {
                "result": Submission.Result.DUPLICATE,
                "correct": False,
                "duplicate": True,
                "message": "You have already solved this challenge.",
                "points_awarded": 0,
                "first_blood": False,
                "total_score": scoring.ledger_total(event.pk, user.pk),
                "submission_id": submission.pk,
            }
        raise
    finally:
        submission_lock.release()


def my_submission_history(user, *, event=None, event_slug=None):
    queryset = Submission.objects.filter(user=user)
    if event is not None:
        queryset = queryset.filter(event=event)
    if event_slug:
        queryset = queryset.filter(event__slug=event_slug)
    return (
        queryset.select_related("challenge")
        .order_by("-created_at", "-id")[:200]
    )
