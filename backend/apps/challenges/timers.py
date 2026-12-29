"""Server-authoritative challenge solving timers."""

from django.db import transaction
from django.utils import timezone

from apps.challenges.models import Challenge, ChallengeTimer
from apps.submissions.models import Solve
from common.exceptions import ApiError


def timer_status(timer: ChallengeTimer | None) -> str:
    if timer is None:
        return "NOT_STARTED"
    if timer.completed_at is not None:
        return "COMPLETED"
    if timer.running:
        return "RUNNING"
    if timer.started_at is not None or timer.accumulated_ms:
        return "PAUSED"
    return "NOT_STARTED"


def timer_payload(timer: ChallengeTimer | None, challenge: Challenge, now=None) -> dict:
    now = now or timezone.now()
    elapsed_ms = timer.elapsed_ms(now) if timer is not None else 0
    return {
        "challenge_id": challenge.pk,
        "status": timer_status(timer),
        "running": bool(timer and timer.running),
        "started_at": timer.started_at.isoformat() if timer and timer.started_at else None,
        "completed_at": timer.completed_at.isoformat() if timer and timer.completed_at else None,
        "accumulated_ms": int(timer.accumulated_ms or 0) if timer else 0,
        "elapsed_ms": elapsed_ms,
        "server_time": now.isoformat(),
    }


def get_timer_payload(user, challenge: Challenge) -> dict:
    timer = ChallengeTimer.objects.filter(user=user, challenge=challenge).first()
    return timer_payload(timer, challenge)


@transaction.atomic
def timer_action(user, challenge: Challenge, action: str, *, request=None) -> dict:
    valid_actions = {"start", "pause", "resume", "reset"}
    if action not in valid_actions:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"action": ["Unknown timer action."]}})
    # Serialise timer changes for this challenge. This locks the challenge row
    # on PostgreSQL and serialises access to one participant's timer here.
    locked_challenge = Challenge.objects.select_for_update().get(pk=challenge.pk)
    now = timezone.now()
    timer = ChallengeTimer.objects.select_for_update().filter(user=user, challenge=locked_challenge).first()
    solved = Solve.objects.filter(challenge=locked_challenge, user=user).exists()
    if solved and action != "resume":
        raise ApiError("ALREADY_SOLVED", "This challenge is already solved. The timer is complete.", 409)
    if solved and action == "resume":
        return timer_payload(timer, locked_challenge, now)
    if action == "reset":
        # A solved timer can never be reset. An unsolved timer may be reset only
        # by the participant who owns it, and only once there is no active solving
        # clock.
        if timer is None:
            return timer_payload(timer, locked_challenge, now)
        if timer.completed_at is not None:
            raise ApiError("ALREADY_SOLVED", "This challenge is already solved. The timer is complete.", 409)
        if timer.running and timer.running_since is not None:
            # Stop the current solving window first, then clear the attempt so the
            # participant can start again without carrying over accumulated time.
            delta = int((now - timer.running_since).total_seconds() * 1000)
            timer.accumulated_ms = int(timer.accumulated_ms or 0) + max(0, delta)
            timer.running = False
            timer.running_since = None
            timer.save(update_fields=["accumulated_ms", "running", "running_since", "updated_at"])
        timer.accumulated_ms = 0
        timer.started_at = None
        timer.completed_at = None
        timer.save(update_fields=["accumulated_ms", "started_at", "completed_at", "updated_at"])
        return timer_payload(timer, locked_challenge, now)
    if timer is None:
        timer = ChallengeTimer.objects.create(
            user=user,
            challenge=locked_challenge,
            started_at=now if action in ("start", "resume") else None,
            running=action in ("start", "resume"),
            running_since=now if action in ("start", "resume") else None,
        )
        return timer_payload(timer, locked_challenge, now)
    if timer.completed_at is not None:
        return timer_payload(timer, locked_challenge, now)
    if action in ("start", "resume"):
        if not timer.running:
            timer.running = True
            timer.running_since = now
            if timer.started_at is None:
                timer.started_at = now
            timer.save(update_fields=["running", "running_since", "started_at", "updated_at"])
    elif action == "pause":
        if timer.running and timer.running_since is not None:
            delta = int((now - timer.running_since).total_seconds() * 1000)
            timer.accumulated_ms = int(timer.accumulated_ms or 0) + max(0, delta)
            timer.running = False
            timer.running_since = None
            timer.save(update_fields=["accumulated_ms", "running", "running_since", "updated_at"])
    return timer_payload(timer, locked_challenge, now)


def complete_timer_for_solve(user, challenge: Challenge, now=None) -> tuple[int | None, object | None]:
    """Stop the participant's timer when a flag is accepted.

    Returns (time_spent_seconds, started_at). Returns (None, None) when the
    participant never started a timer for this challenge.

    When the participant is solving for the first time, the official solving
    duration is still recorded from the server-side attempt, even if they
    started it only moments before submitting the flag.
    """
    now = now or timezone.now()
    timer = ChallengeTimer.objects.select_for_update().filter(user=user, challenge=challenge).first()
    if timer is None or (timer.started_at is None and not timer.accumulated_ms):
        return None, None
    elapsed_ms = timer.elapsed_ms(now)
    timer.accumulated_ms = elapsed_ms
    timer.running = False
    timer.running_since = None
    timer.completed_at = now
    timer.save(update_fields=["accumulated_ms", "running", "running_since", "completed_at", "updated_at"])
    return int(elapsed_ms // 1000), timer.started_at


@transaction.atomic
def start_challenge_attempt(user, challenge: Challenge, *, request=None) -> dict:
    """Start a server-recorded attempt for a downloadable challenge.

    This is the frontend-facing Start Challenge action. It is distinct from the
    low-level timer actions because it is the canonical gate for downloadable
    material and flag submission. It creates or resumes the participant's timer
    and returns the active attempt payload.
    """
    locked = Challenge.objects.select_for_update().select_related("event").get(pk=challenge.pk)
    now = timezone.now()
    timer = ChallengeTimer.objects.select_for_update().filter(user=user, challenge=locked).first()
    if Solve.objects.filter(challenge=locked, user=user).exists():
        raise ApiError("ALREADY_SOLVED", "This challenge is already solved. The timer is complete.", 409)
    if timer is None:
        timer = ChallengeTimer.objects.create(
            user=user,
            challenge=locked,
            started_at=now,
            running=True,
            running_since=now,
        )
    elif not timer.running:
        # Resume a paused attempt instead of creating a second one.
        timer.running = True
        timer.running_since = now
        if timer.started_at is None:
            timer.started_at = now
        timer.save(update_fields=["running", "running_since", "started_at", "updated_at"])
    else:
        # Already running: exact duplicate start requests do not reset the timer.
        pass
    return timer_payload(timer, locked, now)
