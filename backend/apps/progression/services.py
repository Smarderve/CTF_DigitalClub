"""Independent player progression: XP ledger, levels, tiers and achievements.

Progression XP is never competition score. Competition standings stay in
``apps.scoring.services.leaderboard`` and ``ScoreLedger``. This module reads and
writes only ``ProgressAward`` and uses immutable solve records as the source of
truth for solve awards.
"""

from collections import defaultdict

from django.conf import settings
from django.db import transaction
from django.db.models import Sum

from apps.audit import services as audit
from apps.events.models import Event
from apps.progression.models import ProgressAward
from apps.registrations.models import Registration, RegistrationStatus
from apps.submissions.models import Solve
from common.exceptions import ApiError
from common.policy import active_account_statuses, development_mode

DEFAULT_XP_BY_DIFFICULTY = {
    "EASY": 100,
    "MEDIUM": 175,
    "HARD": 275,
    "INSANE": 350,
    "EXPERT": 400,
}
DEFAULT_LEVEL_BASE_XP = 100
DEFAULT_LEVEL_STEP_XP = 25
DEFAULT_TIERS = [
    {"key": "initiate", "label": "Initiate", "min_xp": 0, "description": "First steps into the arena."},
    {"key": "analyst", "label": "Analyst", "min_xp": 300, "description": "Reading systems and finding the first cracks."},
    {"key": "operator", "label": "Operator", "min_xp": 900, "description": "Turning findings into repeatable results."},
    {"key": "specialist", "label": "Specialist", "min_xp": 1800, "description": "Focused skill across multiple disciplines."},
    {"key": "expert", "label": "Expert", "min_xp": 3000, "description": "Solving hard problems under pressure."},
    {"key": "elite", "label": "Elite", "min_xp": 5000, "description": "Consistent high-level performance."},
    {"key": "master", "label": "Master", "min_xp": 8000, "description": "Deep command of offensive and defensive craft."},
    {"key": "grandmaster", "label": "Grandmaster", "min_xp": 12000, "description": "A benchmark competitor in the Digital Club."},
]
DEFAULT_SOLVE_ACHIEVEMENTS = {
    1: "First flag captured",
    5: "Five challenges solved",
    10: "Ten challenges solved",
    25: "Twenty-five challenges solved",
}
REASON_SOLVE = "Challenge solved"


def xp_by_difficulty() -> dict[str, int]:
    configured = getattr(settings, "PROGRESSION_XP_BY_DIFFICULTY", None)
    return dict(configured or DEFAULT_XP_BY_DIFFICULTY)


def xp_for_difficulty(difficulty: str) -> int:
    values = xp_by_difficulty()
    if difficulty not in values:
        raise ValueError(f"No progression XP is configured for difficulty {difficulty!r}.")
    return int(values[difficulty])


def level_base_xp() -> int:
    return int(getattr(settings, "PROGRESSION_LEVEL_BASE_XP", DEFAULT_LEVEL_BASE_XP))


def level_step_xp() -> int:
    return int(getattr(settings, "PROGRESSION_LEVEL_STEP_XP", DEFAULT_LEVEL_STEP_XP))


def configured_tiers() -> list[dict]:
    tiers = getattr(settings, "PROGRESSION_TIERS", None) or DEFAULT_TIERS
    return sorted(
        [
            {
                "key": str(item["key"]),
                "label": str(item["label"]),
                "min_xp": int(item["min_xp"]),
                "description": str(item.get("description", "")),
            }
            for item in tiers
        ],
        key=lambda item: item["min_xp"],
    )


def solve_achievements() -> dict[int, str]:
    configured = getattr(settings, "PROGRESSION_SOLVE_ACHIEVEMENTS", None)
    if configured is None:
        configured = DEFAULT_SOLVE_ACHIEVEMENTS
    return {int(count): str(label) for count, label in configured.items()}


def level_requirement(level: int) -> int:
    """XP required to advance from ``level`` to ``level + 1``."""
    level = max(1, int(level))
    return level_base_xp() + level_step_xp() * (level - 1)


def cumulative_xp_for_level(level: int) -> int:
    """Total XP needed to start ``level``. Level 1 starts at 0 XP."""
    if level <= 1:
        return 0
    n = level - 1
    return level_base_xp() * n + level_step_xp() * (n * (n - 1) // 2)


def level_for_xp(xp: int) -> int:
    xp = max(0, int(xp))
    level = 1
    while xp >= cumulative_xp_for_level(level + 1):
        level += 1
    return level


def tier_for_xp(xp: int) -> dict:
    xp = max(0, int(xp))
    current = configured_tiers()[0]
    for tier in configured_tiers():
        if xp >= tier["min_xp"]:
            current = tier
        else:
            break
    return dict(current)


def next_tier_for_xp(xp: int) -> dict | None:
    xp = max(0, int(xp))
    for tier in configured_tiers():
        if tier["min_xp"] > xp:
            return {
                **tier,
                "xp_required": tier["min_xp"],
                "xp_remaining": max(0, tier["min_xp"] - xp),
            }
    return None


def progression_from_xp(xp: int) -> dict:
    xp = max(0, int(xp))
    level = level_for_xp(xp)
    level_start = cumulative_xp_for_level(level)
    level_end = cumulative_xp_for_level(level + 1)
    required = level_requirement(level)
    level_xp = max(0, xp - level_start)
    span = max(1, level_end - level_start)
    progress_pct = min(100, int(round((level_xp / span) * 100)))
    return {
        "xp": xp,
        "level": level,
        "tier": tier_for_xp(xp),
        "level_xp": level_xp,
        "level_xp_required": required,
        "level_xp_remaining": max(0, required - level_xp),
        "level_start_xp": level_start,
        "level_end_xp": level_end,
        "level_progress_pct": progress_pct,
        "next_tier": next_tier_for_xp(xp),
        "formula": "Level XP = 100 + 25 * (L - 1). Solve XP: Easy 100, Medium 175, Hard 275, Insane 350, Expert 400.",
    }


def ledger_total(event_id: int, user_id: int) -> int:
    return int(
        ProgressAward.objects.filter(event_id=event_id, user_id=user_id).aggregate(
            total=Sum("xp_awarded")
        )["total"]
        or 0
    )


def progression_payload(event_id: int, user_id: int) -> dict:
    return progression_from_xp(ledger_total(event_id, user_id))


def _notify_progress(*, award, before: dict, after: dict, first_blood: bool, solve=None):
    """Use the existing notification system for real progression events."""
    from apps.notifications import services as notifications
    from apps.notifications.models import Notification

    user = award.user
    event = award.event
    action_url = f"/participants/{user.username}/"
    if after["level"] > before["level"]:
        notifications.notify(
            user=user,
            event=event,
            kind=Notification.Kind.PROGRESSION_LEVEL_UP,
            category=Notification.Category.PROGRESSION,
            title=f"Level {after['level']} reached",
            message=f"You reached progression level {after['level']} with {after['xp']:,} total XP.",
            data={
                "level": after["level"],
                "total_xp": after["xp"],
                "tier": after["tier"]["key"],
                "progress_award_id": award.pk,
            },
            action_url=action_url,
            dedupe_key=f"progression-level:{event.pk}:{user.pk}:{after['level']}",
        )
    if after["tier"]["key"] != before["tier"]["key"]:
        notifications.notify(
            user=user,
            event=event,
            kind=Notification.Kind.PROGRESSION_TIER_UP,
            category=Notification.Category.PROGRESSION,
            title=f"Tier advanced: {after['tier']['label']}",
            message=f"You entered the {after['tier']['label']} tier at {after['xp']:,} total XP.",
            data={
                "tier": after["tier"]["key"],
                "tier_label": after["tier"]["label"],
                "total_xp": after["xp"],
                "progress_award_id": award.pk,
            },
            action_url=action_url,
            dedupe_key=f"progression-tier:{event.pk}:{user.pk}:{after['tier']['key']}",
        )
    if first_blood and solve is not None:
        challenge = solve.challenge
        notifications.notify(
            user=user,
            event=event,
            kind=Notification.Kind.FIRST_BLOOD,
            category=Notification.Category.PROGRESSION,
            title="First Blood achievement",
            message=f"You were the first to solve {challenge.title}.",
            data={
                "solve_id": solve.pk,
                "challenge_id": challenge.pk,
                "challenge_title": challenge.title,
                "achievement": "FIRST_BLOOD",
            },
            action_url=f"/challenges/{challenge.pk}",
            dedupe_key=f"first-blood:{solve.pk}",
        )
    if solve is not None:
        solved_count = Solve.objects.filter(event=event, user=user).count()
        label = solve_achievements().get(solved_count)
        if label:
            notifications.notify(
                user=user,
                event=event,
                kind=Notification.Kind.ACHIEVEMENT_UNLOCKED,
                category=Notification.Category.PROGRESSION,
                title=f"Achievement unlocked: {label}",
                message=f"You unlocked “{label}” after solving {solved_count} challenge"
                f"{'' if solved_count == 1 else 's'}.",
                data={
                    "achievement": f"SOLVE_{solved_count}",
                    "solved_count": solved_count,
                    "solve_id": solve.pk,
                },
                action_url=action_url,
                dedupe_key=f"achievement:solve-milestone:{event.pk}:{user.pk}:{solved_count}",
            )


@transaction.atomic
def award_for_solve(solve: Solve, *, request=None) -> dict:
    """Award progression XP once for an authoritative solve record."""
    existing = (
        ProgressAward.objects.select_related("user", "event")
        .filter(solve=solve)
        .first()
    )
    if existing is None:
        existing = (
            ProgressAward.objects.select_related("user", "event")
            .filter(user_id=solve.user_id, challenge_id=solve.challenge_id)
            .first()
        )
    if existing is not None:
        return {
            "award": existing,
            "awarded": False,
            "xp_awarded": 0,
            "progression": progression_payload(solve.event_id, solve.user_id),
        }

    total_before = ledger_total(solve.event_id, solve.user_id)
    before = progression_from_xp(total_before)
    challenge = solve.challenge
    difficulty = challenge.difficulty
    xp = xp_for_difficulty(difficulty)
    award = ProgressAward.objects.create(
        user=solve.user,
        event_id=solve.event_id,
        challenge=challenge,
        solve=solve,
        xp_awarded=xp,
        difficulty_at_solve=difficulty,
        reason=REASON_SOLVE,
    )
    after_xp = total_before + xp
    after = progression_from_xp(after_xp)
    _notify_progress(award=award, before=before, after=after, first_blood=bool(solve.is_first_blood), solve=solve)
    audit.record(
        actor=solve.user,
        action_code="progression.solve_xp_awarded",
        target_type="progress_award",
        target_id=award.pk,
        event_id=solve.event_id,
        request=request,
        after={
            "solve_id": solve.pk,
            "challenge_id": challenge.pk,
            "difficulty": difficulty,
            "xp_awarded": xp,
            "total_xp": after_xp,
            "level": after["level"],
            "tier": after["tier"]["key"],
        },
    )
    return {
        "award": award,
        "awarded": True,
        "xp_awarded": xp,
        "progression": after,
    }


def _require_adjust_permission(actor) -> None:
    from apps.accounts.roles import PermissionCode

    if actor is None or not actor.is_authenticated or not actor.has_permission(PermissionCode.SCORING_ADJUST):
        raise ApiError("FORBIDDEN", "You do not have permission to adjust progression XP.", 403)


@transaction.atomic
def adjust_progress(actor, *, event_id: int, user_id: int, xp: int, reason: str, request=None) -> ProgressAward:
    """Authorised, append-only, audited manual progression correction."""
    _require_adjust_permission(actor)
    try:
        xp = int(xp)
        user_id = int(user_id)
    except (TypeError, ValueError):
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"xp": ["Enter an integer XP amount."]}})
    reason = (reason or "").strip()
    if xp == 0:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"xp": ["XP correction must not be zero."]}})
    if not reason:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"reason": ["Enter a reason for the correction."]}})
    event = Event.objects.select_for_update().filter(pk=event_id).first()
    if event is None:
        raise ApiError("NOT_FOUND", "Event not found.", 404)
    registrations = Registration.objects.filter(event=event, user_id=user_id)
    if not development_mode():
        registrations = registrations.filter(status=RegistrationStatus.APPROVED)
    eligible = registrations.filter(
        user__account_status__in=active_account_statuses(),
        user__is_active=True,
    ).exists()
    if not eligible:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"user_id": ["User has no approved registration for this event."]}})
    total_before = ledger_total(event.pk, user_id)
    total_after = total_before + xp
    if total_after < 0:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"xp": ["Total progression XP cannot be negative."]}})
    before = progression_from_xp(total_before)
    award = ProgressAward.objects.create(
        user_id=user_id,
        event=event,
        challenge=None,
        solve=None,
        xp_awarded=xp,
        difficulty_at_solve="",
        reason=f"Administrative correction: {reason}"[:255],
        awarded_by=actor,
    )
    after = progression_from_xp(total_after)
    _notify_progress(award=award, before=before, after=after, first_blood=False, solve=None)
    audit.record(
        actor=actor,
        action_code="progression.adjustment",
        target_type="progress_award",
        target_id=award.pk,
        event_id=event.pk,
        request=request,
        reason=reason,
        before={"total_xp": total_before, "level": before["level"], "tier": before["tier"]["key"]},
        after={
            "total_xp": total_after,
            "xp_awarded": xp,
            "level": after["level"],
            "tier": after["tier"]["key"],
            "user_id": user_id,
        },
    )
    return award


def reconcile_progress_for_event(event_id: int, *, reason: str = "Backfilled from authoritative solve") -> int:
    """Create missing solve awards from immutable Solve rows, idempotently."""
    created = 0
    solves = Solve.objects.filter(event_id=event_id).select_related("challenge", "user").order_by("solved_at", "id")
    for solve in solves.iterator():
        if ProgressAward.objects.filter(solve_id=solve.pk).exists():
            continue
        xp = xp_for_difficulty(solve.challenge.difficulty)
        try:
            with transaction.atomic():
                ProgressAward.objects.create(
                    user_id=solve.user_id,
                    event_id=solve.event_id,
                    challenge_id=solve.challenge_id,
                    solve_id=solve.pk,
                    xp_awarded=xp,
                    difficulty_at_solve=solve.challenge.difficulty,
                    reason=reason,
                )
                created += 1
        except Exception:
            if not ProgressAward.objects.filter(solve_id=solve.pk).exists():
                raise
    return created


def first_blood_achievements(*, event_id: int, user_id: int) -> list[dict]:
    solves = (
        Solve.objects.filter(event_id=event_id, user_id=user_id, is_first_blood=True)
        .select_related("challenge")
        .order_by("-solved_at", "-id")
    )
    return [
        {
            "id": solve.pk,
            "achievement": "FIRST_BLOOD",
            "title": "First Blood",
            "challenge": {
                "id": solve.challenge_id,
                "title": solve.challenge.title,
                "category": solve.challenge.category.name,
                "difficulty": solve.challenge.difficulty,
            },
            "solved_at": solve.solved_at.isoformat(),
            "competition_points": solve.awarded_points,
        }
        for solve in solves
    ]


def achievement_history(*, event_id: int, user_id: int, limit: int = 40) -> list[dict]:
    """Real progression milestones reconstructed from awards and solves."""
    awards = list(
        ProgressAward.objects.filter(event_id=event_id, user_id=user_id)
        .select_related("challenge", "solve", "solve__challenge")
        .order_by("created_at", "id")
    )
    solve_awards = [award for award in awards if award.solve_id]
    achievements = solve_achievements()
    events: list[dict] = []
    running_xp = 0
    solved_count = 0
    for award in awards:
        before = progression_from_xp(running_xp)
        running_xp += award.xp_awarded
        after = progression_from_xp(running_xp)
        created_at = award.created_at.isoformat()
        solve = award.solve if award.solve_id else None
        if solve is not None:
            solved_count += 1
            label = achievements.get(solved_count)
            if label:
                events.append(
                    {
                        "id": f"achievement-solve-{solved_count}-{award.pk}",
                        "type": "ACHIEVEMENT",
                        "achievement": f"SOLVE_{solved_count}",
                        "title": label,
                        "description": f"Solved {solve.challenge.title}.",
                        "challenge": {
                            "id": solve.challenge_id,
                            "title": solve.challenge.title,
                            "category": solve.challenge.category.name,
                            "difficulty": solve.challenge.difficulty,
                        },
                        "xp": award.xp_awarded,
                        "created_at": solve.solved_at.isoformat(),
                    }
                )
            if solve.is_first_blood:
                events.append(
                    {
                        "id": f"achievement-first-blood-{solve.pk}",
                        "type": "FIRST_BLOOD",
                        "achievement": "FIRST_BLOOD",
                        "title": "First Blood",
                        "description": f"First solver on {solve.challenge.title}.",
                        "challenge": {
                            "id": solve.challenge_id,
                            "title": solve.challenge.title,
                            "category": solve.challenge.category.name,
                            "difficulty": solve.challenge.difficulty,
                        },
                        "xp": award.xp_awarded,
                        "created_at": solve.solved_at.isoformat(),
                    }
                )
        if after["tier"]["key"] != before["tier"]["key"]:
            events.append(
                {
                    "id": f"tier-{after['tier']['key']}-{award.pk}",
                    "type": "TIER",
                    "achievement": f"TIER_{after['tier']['key'].upper()}",
                    "title": f"Tier advanced: {after['tier']['label']}",
                    "description": f"Reached {after['tier']['label']} at {running_xp:,} total XP.",
                    "challenge": None,
                    "xp": award.xp_awarded,
                    "created_at": created_at,
                }
            )
        if after["level"] > before["level"]:
            events.append(
                {
                    "id": f"level-{after['level']}-{award.pk}",
                    "type": "LEVEL",
                    "achievement": f"LEVEL_{after['level']}",
                    "title": f"Reached level {after['level']}",
                    "description": f"Total progression XP is now {running_xp:,}.",
                    "challenge": None,
                    "xp": award.xp_awarded,
                    "created_at": created_at,
                }
            )
    events.sort(key=lambda item: (item["created_at"], item["id"]), reverse=True)
    return events[:limit]
