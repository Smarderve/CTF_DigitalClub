"""Deterministic scoring, immutable ledger, rankings and score adjustments (D-03/D-04/D-10)."""

from collections import defaultdict
from decimal import Decimal, ROUND_HALF_UP, localcontext

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from apps.accounts.models import User
from apps.accounts.roles import PermissionCode
from apps.audit import services as audit
from apps.events.models import Event
from apps.registrations.models import Registration, RegistrationStatus
from apps.scoring.models import ScoreAdjustment, ScoreLedger
from apps.submissions.models import Solve
from common.exceptions import ApiError
from common.policy import active_account_statuses, challenge_access_statuses, development_mode

STRATEGY_KEY = "logarithmic_decay"
RULE_VERSION = "ADR-006-v1"


def _require_permission(actor, code: str) -> None:
    if actor is None or not getattr(actor, "is_authenticated", False):
        raise ApiError("NOT_AUTHENTICATED", "Authentication is required.", 401)
    if not actor.is_active or actor.account_status != User.AccountStatus.ACTIVE:
        raise ApiError("ACCOUNT_INACTIVE", "This account is not active.", 403)
    if not actor.has_permission(code):
        raise ApiError("FORBIDDEN", "You do not have permission to perform this action.", 403)
    if not actor.has_confirmed_mfa and not development_mode():
        raise ApiError("MFA_REQUIRED", "Multi-factor authentication is required for administrative access.", 403)


def validate_scoring_params(*, points_mode, fixed_points, initial_points, minimum_points, decay_span):
    errors = {}
    if points_mode == "FIXED":
        if not isinstance(fixed_points, int) or fixed_points <= 0:
            errors["fixed_points"] = ["Fixed points must be a positive integer."]
    elif points_mode == "DYNAMIC":
        if not isinstance(initial_points, int) or initial_points <= 0:
            errors["initial_points"] = ["Initial points must be a positive integer."]
        if not isinstance(minimum_points, int) or minimum_points < 0:
            errors["minimum_points"] = ["Minimum points cannot be negative."]
        elif isinstance(initial_points, int) and minimum_points > initial_points:
            errors["minimum_points"] = ["Minimum points cannot exceed initial points."]
        if not isinstance(decay_span, int) or decay_span < 1:
            errors["decay_span"] = ["Decay span must be at least 1."]
    else:
        errors["points_mode"] = ["Unknown scoring mode."]
    return errors


def logarithmic_points(*, initial_points: int, minimum_points: int, decay_span: int, solve_count_before: int) -> int:
    """Evaluate ADR-006 with fixed-precision Decimal arithmetic and round half up."""
    if initial_points <= 0 or minimum_points < 0 or minimum_points > initial_points or decay_span < 1:
        raise ValueError("Invalid dynamic scoring parameters.")
    if solve_count_before <= 0:
        return initial_points
    if solve_count_before >= decay_span:
        return minimum_points
    with localcontext() as ctx:
        ctx.prec = 28
        initial = Decimal(initial_points)
        floor = Decimal(minimum_points)
        fraction = Decimal(1 + solve_count_before).ln() / Decimal(1 + decay_span).ln()
        value = initial - (initial - floor) * fraction
        rounded = int(value.quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    return max(minimum_points, min(initial_points, rounded))


def calculate_award(challenge, solve_count_before: int | None = None) -> tuple[int, dict]:
    count = challenge.solve_count if solve_count_before is None else solve_count_before
    if challenge.points_mode == "FIXED":
        points = int(challenge.fixed_points)
        context = {
            "strategy_key": "fixed",
            "rule_version": RULE_VERSION,
            "points_mode": "FIXED",
            "fixed_points": points,
            "solve_count_before": count,
        }
        return points, context
    points = logarithmic_points(
        initial_points=challenge.initial_points,
        minimum_points=challenge.minimum_points,
        decay_span=challenge.decay_span,
        solve_count_before=count,
    )
    context = {
        "strategy_key": STRATEGY_KEY,
        "rule_version": RULE_VERSION,
        "points_mode": "DYNAMIC",
        "initial_points": challenge.initial_points,
        "minimum_points": challenge.minimum_points,
        "decay_span": challenge.decay_span,
        "solve_count_before": count,
        "formula": "initial-(initial-minimum)*ln(1+count)/ln(1+span), round_half_up",
        "awarded_points": points,
    }
    return points, context


def current_points(challenge) -> int:
    points, _ = calculate_award(challenge, challenge.solve_count)
    return points


def ledger_total(event_id: int, user_id: int) -> int:
    return ScoreLedger.objects.filter(event_id=event_id, user_id=user_id).aggregate(total=Sum("points"))["total"] or 0


def eligible_competitor_registrations(event: Event):
    """Registered competitors eligible for the competitive standings.

    A completed competitor registration is enough to appear in the standings.
    Administrator approval stays a separate review state and never hides an
    eligible competitor (including one with zero points).
    """
    return Registration.objects.filter(
        event=event,
        status__in=challenge_access_statuses(),
        audience=Registration.Audience.COMPETITOR,
        user__account_category=User.AccountCategory.COMPETITOR,
        user__account_status__in=active_account_statuses(),
        user__is_active=True,
    )


def leaderboard(event: Event, *, public: bool = True, limit: int | None = None) -> list[dict]:
    """Authoritative standings built from eligible competitors, not only solvers.

    Every eligible competitor is listed with zero defaults before any solve.
    Guests/attendees are never inserted into competitive rankings. Development
    mode lists every active competitor account immediately, even without an
    approved registration or email verification.
    """
    from apps.accounts.services import avatar_url_for, avatar_variant_for, university_display_payload

    regs_by_user: dict[int, Registration] = {}
    users: list[User] = []
    if development_mode():
        user_qs = (
            User.objects.filter(
                account_category=User.AccountCategory.COMPETITOR,
                account_status__in=active_account_statuses(),
                is_active=True,
            )
            .select_related("university")
            .order_by("id")
        )
        if public:
            user_qs = user_qs.filter(public_listing_opt_out=False)
        users = list(user_qs)
        registrations = (
            Registration.objects.filter(event=event, user_id__in=[user.pk for user in users])
            .select_related("university")
            .order_by("id")
        )
        for reg in registrations:
            regs_by_user.setdefault(reg.user_id, reg)
    else:
        registrations = eligible_competitor_registrations(event).select_related(
            "user", "user__university", "university"
        ).order_by("id")
        if public:
            registrations = registrations.filter(user__public_listing_opt_out=False)
        seen_users: set[int] = set()
        for reg in registrations:
            if reg.user_id in seen_users:
                continue
            seen_users.add(reg.user_id)
            users.append(reg.user)
            regs_by_user[reg.user_id] = reg

    user_ids = [user.pk for user in users]
    totals = defaultdict(int)
    last_times = {}
    for row in (
        ScoreLedger.objects.filter(event=event, user_id__in=user_ids)
        .values("user_id")
        .annotate(total=Sum("points"))
    ):
        totals[row["user_id"]] = row["total"] or 0
    for entry in ScoreLedger.objects.filter(event=event, user_id__in=user_ids).values("user_id", "created_at"):
        current = last_times.get(entry["user_id"])
        if current is None or entry["created_at"] > current:
            last_times[entry["user_id"]] = entry["created_at"]
    solve_counts = defaultdict(int)
    first_blood_counts = defaultdict(int)
    for row in Solve.objects.filter(event=event, user_id__in=user_ids).values("user_id", "is_first_blood"):
        solve_counts[row["user_id"]] += 1
        if row["is_first_blood"]:
            first_blood_counts[row["user_id"]] += 1

    def sort_key(user):
        reg = regs_by_user.get(user.pk)
        score_at = last_times.get(user.pk)
        return (
            -totals.get(user.pk, 0),
            -solve_counts.get(user.pk, 0),
            float("inf") if score_at is None else score_at.timestamp(),
            reg.pk if reg is not None else 0,
            user.pk,
        )

    ordered = sorted(users, key=sort_key)
    if limit is not None:
        ordered = ordered[:limit]
    results = []
    for index, user in enumerate(ordered, start=1):
        reg = regs_by_user.get(user.pk)
        full_name = user.full_name or f"{user.first_name} {user.last_name}".strip() or user.username
        row = {
            "rank": index,
            "username": user.username,
            "full_name": full_name,
            "avatar_url": avatar_url_for(user),
            "avatar_variant": avatar_variant_for(user),
            "university": university_display_payload(user, reg),
            "points": totals.get(user.pk, 0),
            "solves": solve_counts.get(user.pk, 0),
            "first_bloods": first_blood_counts.get(user.pk, 0),
        }
        if not public:
            score_at = last_times.get(user.pk)
            row.update(
                {
                    "user_id": user.pk,
                    "email": user.email,
                    "registration_id": reg.pk if reg is not None else None,
                    "public_listing_opt_out": user.public_listing_opt_out,
                    "final_score_reached_at": score_at.isoformat() if score_at else None,
                }
            )
        results.append(row)
    return results


def public_feed(event: Event, *, limit: int = 30) -> dict:
    if event.scoreboard_freeze_enabled and event.results_published_at is None:
        return {"frozen": True, "activity": [], "first_bloods": []}
    from apps.accounts.services import avatar_url_for, avatar_variant_for

    solves = (
        Solve.objects.filter(
            event=event,
            user__account_status=User.AccountStatus.ACTIVE,
            user__public_listing_opt_out=False,
        )
        .select_related("challenge", "user", "registration__university")
        .order_by("-solved_at", "-id")[:limit]
    )
    activity = [
        {
            "challenge": {"id": solve.challenge_id, "title": solve.challenge.title, "category": solve.challenge.category.name},
            "username": solve.user.username,
            "avatar_url": avatar_url_for(solve.user),
            "avatar_variant": avatar_variant_for(solve.user),
            "university": {
                "name": solve.registration.university.name,
                "short_name": solve.registration.university.short_name,
            }
            if solve.registration_id and solve.registration
            else None,
            "points": solve.awarded_points,
            "is_first_blood": solve.is_first_blood,
            "solved_at": solve.solved_at.isoformat(),
        }
        for solve in solves
    ]
    return {"frozen": False, "activity": activity, "first_bloods": [item for item in activity if item["is_first_blood"]]}


def public_results_payload(event: Event | None) -> dict:
    if event is None:
        return {"results": [], "activity": [], "first_bloods": [], "frozen": False}
    feed = public_feed(event)
    if feed["frozen"]:
        return {"results": [], "activity": [], "first_bloods": [], "frozen": True}
    return {
        "results": leaderboard(event, public=True),
        "activity": feed["activity"],
        "first_bloods": feed["first_bloods"],
        "frozen": False,
    }


def _append_ledger(**kwargs) -> ScoreLedger:
    return ScoreLedger.objects.create(**kwargs)


def _apply_adjustment(adjustment: ScoreAdjustment, actor) -> ScoreAdjustment:
    total_before = ledger_total(adjustment.event_id, adjustment.user_id)
    entry = _append_ledger(
        event_id=adjustment.event_id,
        user_id=adjustment.user_id,
        registration=Registration.objects.filter(event_id=adjustment.event_id, user_id=adjustment.user_id, status=RegistrationStatus.APPROVED).first(),
        entry_type=ScoreLedger.EntryType.ADJUSTMENT,
        points=adjustment.points,
        score_after=total_before + adjustment.points,
        scoring_context={"adjustment_id": adjustment.pk, "before_total": total_before},
        reason=adjustment.reason,
        actor=actor,
        unique_key=f"adjustment:{adjustment.pk}",
    )
    adjustment.status = ScoreAdjustment.Status.APPROVED
    adjustment.approved_by = actor
    adjustment.approved_at = timezone.now()
    adjustment.ledger_entry = entry
    adjustment.save(update_fields=["status", "approved_by", "approved_at", "ledger_entry"])
    return adjustment


def adjustment_payload(adjustment: ScoreAdjustment) -> dict:
    return {
        "id": adjustment.pk,
        "event_id": adjustment.event_id,
        "user_id": adjustment.user_id,
        "points": adjustment.points,
        "reason": adjustment.reason,
        "requires_dual_approval": adjustment.requires_dual_approval,
        "status": adjustment.status,
        "requested_by_id": adjustment.requested_by_id,
        "approved_by_id": adjustment.approved_by_id,
        "approved_at": adjustment.approved_at.isoformat() if adjustment.approved_at else None,
        "ledger_entry_id": adjustment.ledger_entry_id,
        "created_at": adjustment.created_at.isoformat(),
    }


@transaction.atomic
def request_adjustment(actor, *, event_id: int, user_id: int, points: int, reason: str, request=None) -> ScoreAdjustment:
    _require_permission(actor, PermissionCode.SCORING_ADJUST)
    event = Event.objects.select_for_update().filter(pk=event_id).first()
    if event is None:
        raise ApiError("NOT_FOUND", "Event not found.", 404)
    reason = (reason or "").strip()
    if not reason:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"reason": ["A reason is required."]}})
    if not isinstance(points, int) or points == 0:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"points": ["Enter a non-zero integer."]}})
    if not Registration.objects.filter(event=event, user_id=user_id, status=RegistrationStatus.APPROVED).exists():
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"user_id": ["User has no approved registration for this event."]}})
    board = leaderboard(event, public=False)
    leader_score = max((row["points"] for row in board), default=0)
    dual = leader_score <= 0 or abs(points) * 10 > leader_score or event.results_published_at is not None
    adjustment = ScoreAdjustment.objects.create(
        event=event,
        user_id=user_id,
        points=points,
        reason=reason[:500],
        requires_dual_approval=dual,
        requested_by=actor,
        status=ScoreAdjustment.Status.PENDING,
    )
    if not dual:
        adjustment = _apply_adjustment(adjustment, actor)
    audit.record(
        actor=actor,
        action_code="score.adjustment_requested",
        target_type="score_adjustment",
        target_id=adjustment.pk,
        event_id=event.pk,
        reason=reason,
        request=request,
        after={"user_id": user_id, "points": points, "dual": dual, "status": adjustment.status},
    )
    return adjustment


@transaction.atomic
def approve_adjustment(actor, adjustment_id: int, *, request=None) -> ScoreAdjustment:
    _require_permission(actor, PermissionCode.SCORING_ADJUST)
    adjustment = ScoreAdjustment.objects.select_for_update().select_related("event").filter(pk=adjustment_id).first()
    if adjustment is None:
        raise ApiError("NOT_FOUND", "Score adjustment not found.", 404)
    if adjustment.status != ScoreAdjustment.Status.PENDING:
        raise ApiError("ADJUSTMENT_NOT_PENDING", "This adjustment is not waiting for approval.", 409)
    if adjustment.requested_by_id == actor.pk:
        raise ApiError("SELF_APPROVAL_FORBIDDEN", "You cannot approve your own score adjustment.", 403)
    adjustment = _apply_adjustment(adjustment, actor)
    audit.record(
        actor=actor,
        action_code="score.adjustment_approved",
        target_type="score_adjustment",
        target_id=adjustment.pk,
        event_id=adjustment.event_id,
        reason=adjustment.reason,
        request=request,
        after={"status": adjustment.status, "approved_by": actor.pk},
    )
    return adjustment


@transaction.atomic
def reject_adjustment(actor, adjustment_id: int, *, reason: str = "", request=None) -> ScoreAdjustment:
    _require_permission(actor, PermissionCode.SCORING_ADJUST)
    adjustment = ScoreAdjustment.objects.select_for_update().filter(pk=adjustment_id).first()
    if adjustment is None:
        raise ApiError("NOT_FOUND", "Score adjustment not found.", 404)
    if adjustment.status != ScoreAdjustment.Status.PENDING:
        raise ApiError("ADJUSTMENT_NOT_PENDING", "This adjustment is not waiting for approval.", 409)
    if adjustment.requested_by_id == actor.pk:
        raise ApiError("SELF_APPROVAL_FORBIDDEN", "You cannot reject your own score adjustment here.", 403)
    adjustment.status = ScoreAdjustment.Status.REJECTED
    adjustment.save(update_fields=["status"])
    audit.record(
        actor=actor,
        action_code="score.adjustment_rejected",
        target_type="score_adjustment",
        target_id=adjustment.pk,
        event_id=adjustment.event_id,
        reason=reason or adjustment.reason,
        request=request,
    )
    return adjustment


@transaction.atomic
def revalue_challenge(actor, challenge_id: int, *, config: dict, reason: str, request=None) -> int:
    from apps.challenges.models import Challenge

    _require_permission(actor, PermissionCode.SCORING_CONFIGURE)
    challenge = Challenge.objects.select_for_update().filter(pk=challenge_id).first()
    if challenge is None:
        raise ApiError("NOT_FOUND", "Challenge not found.", 404)
    if not (reason or "").strip():
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"reason": ["A reason is required."]}})
    old_config = {
        "points_mode": challenge.points_mode,
        "fixed_points": challenge.fixed_points,
        "initial_points": challenge.initial_points,
        "minimum_points": challenge.minimum_points,
        "decay_span": challenge.decay_span,
    }
    for field in old_config:
        if field in config and config[field] is not None:
            setattr(challenge, field, config[field])
    errors = validate_scoring_params(
        points_mode=challenge.points_mode,
        fixed_points=challenge.fixed_points,
        initial_points=challenge.initial_points,
        minimum_points=challenge.minimum_points,
        decay_span=challenge.decay_span,
    )
    if errors:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": errors})
    challenge.save()
    created = 0
    solves = Solve.objects.filter(challenge=challenge).order_by("solved_at", "id")
    for index, solve in enumerate(solves):
        new_points, context = calculate_award(challenge, index)
        delta = new_points - solve.awarded_points
        if delta == 0:
            continue
        total_before = ledger_total(challenge.event_id, solve.user_id)
        _append_ledger(
            event=challenge.event,
            user=solve.user,
            registration=solve.registration,
            challenge=challenge,
            submission=None,
            entry_type=ScoreLedger.EntryType.RULE_REVALUATION,
            points=delta,
            score_after=total_before + delta,
            scoring_context={
                "solve_id": solve.pk,
                "original_points": solve.awarded_points,
                "revalued_points": new_points,
                "old_config": old_config,
                "new_config": {k: getattr(challenge, k) for k in old_config},
                "rule_version": RULE_VERSION,
                "strategy": context,
            },
            reason=reason[:500],
            actor=actor,
            unique_key=None,
        )
        created += 1
    audit.record(
        actor=actor,
        action_code="score.rule_revaluation",
        target_type="challenge",
        target_id=challenge.pk,
        event_id=challenge.event_id,
        reason=reason,
        request=request,
        before=old_config,
        after={**old_config, "new": {k: getattr(challenge, k) for k in old_config}, "ledger_entries": created},
    )
    return created


def reconcile_event(event: Event) -> dict:
    solves = list(Solve.objects.filter(event=event))
    solve_keys = {f"solve:{solve.challenge_id}:{solve.user_id}": solve for solve in solves}
    ledger_solves = {
        entry.unique_key: entry
        for entry in ScoreLedger.objects.filter(event=event, entry_type=ScoreLedger.EntryType.SOLVE)
    }
    missing_ledger = sorted(set(solve_keys) - set(ledger_solves))
    missing_solves = sorted(key for key in set(ledger_solves) - set(solve_keys) if key)
    mismatched = []
    for key in set(solve_keys) & set(ledger_solves):
        if solve_keys[key].awarded_points != ledger_solves[key].points:
            mismatched.append(key)
    first_blood_count = sum(1 for solve in solves if solve.is_first_blood)
    first_blood_challenges = len({solve.challenge_id for solve in solves if solve.is_first_blood})
    return {
        "event_id": event.pk,
        "solves": len(solves),
        "solve_ledger_entries": len(ledger_solves),
        "missing_ledger": missing_ledger,
        "missing_solves": missing_solves,
        "award_mismatches": sorted(mismatched),
        "first_blood_duplicates": first_blood_count - first_blood_challenges,
        "consistent": not missing_ledger and not missing_solves and not mismatched and first_blood_count == first_blood_challenges,
    }
