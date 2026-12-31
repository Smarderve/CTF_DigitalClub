"""Live challenge activity announcements.

The backend creates these notifications from confirmed solve events. Each
recipient gets one notification row with a dedupe key, so retries, duplicate
submissions and repeated SSE connections cannot duplicate an announcement.
"""

from apps.notifications.models import Notification
from apps.notifications.services import notify

MILESTONE_STEP = 5
LIVE_EVENT_FIRST_BLOOD = "FIRST_BLOOD"
LIVE_EVENT_SOLVE = "SOLVE"
LIVE_EVENT_MILESTONE = "MILESTONE"


def eligible_competitor_ids(event, *, exclude_user_id: int | None = None) -> list[int]:
    """Active approved competitors for the event, optionally excluding the solver."""
    from apps.scoring import services as scoring

    ids = list(
        scoring.eligible_competitor_registrations(event)
        .values_list("user_id", flat=True)
        .distinct()
    )
    if exclude_user_id is not None:
        ids = [user_id for user_id in ids if user_id != exclude_user_id]
    return ids


def _notify_recipients(
    *,
    recipients: list[int],
    event,
    kind: str,
    title: str,
    message: str,
    data: dict,
    dedupe_prefix: str,
) -> int:
    from django.contrib.auth import get_user_model

    users = get_user_model().objects.in_bulk(recipients)
    created = 0
    for user_id in recipients:
        recipient = users.get(user_id)
        if recipient is None:
            continue
        existing = Notification.objects.filter(dedupe_key=f"{dedupe_prefix}:{user_id}").exists()
        if existing:
            continue
        notify(
            user=recipient,
            event=event,
            kind=kind,
            category=Notification.Category.CHALLENGES,
            title=title,
            message=message,
            data=data,
            dedupe_key=f"{dedupe_prefix}:{user_id}",
            action_url=data.get("action_url"),
        )
        created += 1
    return created


def announce_solve(*, solve, challenge, event, user, is_first_blood: bool, solve_count: int) -> None:
    """Create live activity notifications for one confirmed unique solve.

    Called inside the solve transaction. Duplicate submissions return before
    this function, and the dedupe key makes every announcement one-shot.
    """
    if not challenge.is_released:
        return

    username = user.username
    challenge_title = challenge.title
    action_url = f"/challenges/{challenge.pk}"
    recipients = eligible_competitor_ids(event, exclude_user_id=user.pk)
    shared_data = {
        "live_activity": True,
        "solve_id": solve.pk,
        "challenge_id": challenge.pk,
        "challenge_title": challenge_title,
        "challenge_slug": challenge.slug,
        "username": username,
        "solve_count": solve_count,
        "action_url": action_url,
    }

    if recipients:
        if is_first_blood:
            _notify_recipients(
                recipients=recipients,
                event=event,
                kind=Notification.Kind.FIRST_BLOOD_ANNOUNCEMENT,
                title="First Blood!",
                message=f"🔥 FIRST BLOOD! {username} just conquered {challenge_title}!",
                data={**shared_data, "event_type": LIVE_EVENT_FIRST_BLOOD, "first_blood": True},
                dedupe_prefix=f"live:first-blood:{solve.pk}",
            )
        else:
            _notify_recipients(
                recipients=recipients,
                event=event,
                kind=Notification.Kind.CHALLENGE_SOLVED,
                title="Challenge solved",
                message=f"{username} just solved {challenge_title}!",
                data={**shared_data, "event_type": LIVE_EVENT_SOLVE, "first_blood": False},
                dedupe_prefix=f"live:solve:{solve.pk}",
            )

        if solve_count > 0 and solve_count % MILESTONE_STEP == 0:
            _notify_recipients(
                recipients=recipients,
                event=event,
                kind=Notification.Kind.SOLVE_MILESTONE,
                title="Solver milestone",
                message=f"{solve_count} competitors have now conquered {challenge_title}!",
                data={
                    **shared_data,
                    "event_type": LIVE_EVENT_MILESTONE,
                    "milestone": solve_count,
                    "first_blood": False,
                },
                dedupe_prefix=f"live:milestone:{challenge.pk}:{solve_count}",
            )



def latest_notification_id(user_id: int) -> int:
    """Baseline id so a new stream never replays older notifications."""
    value = (
        Notification.objects.filter(user_id=user_id)
        .order_by("-id")
        .values_list("id", flat=True)
        .first()
    )
    return int(value or 0)


# Compatibility helper for code that used the old live module directly.
def latest_id(user_id: int) -> int:
    return latest_notification_id(user_id)


def live_notifications_after(user_id: int, after_id: int, *, limit: int = 100) -> tuple[list[Notification], int]:
    """Return new live activity notifications for one user after ``after_id``."""
    rows = list(
        Notification.objects.filter(user_id=user_id, id__gt=after_id)
        .select_related("event")
        .order_by("id")[:limit]
    )
    last_id = after_id
    live_rows: list[Notification] = []
    for row in rows:
        last_id = row.pk
        if (row.data or {}).get("live_activity"):
            live_rows.append(row)
    return live_rows, last_id
