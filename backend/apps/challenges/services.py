"""Challenge configuration, static attachments, hints and secure access."""

import hashlib
import hmac
import os
import re
import uuid

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.utils.text import slugify

from apps.accounts.models import User
from apps.accounts.roles import PermissionCode
from apps.audit import services as audit
from apps.challenges.categories import (
    CATEGORY_DEFINITIONS,
    category_reference_for_event,
    normalize_category_reference,
)
from apps.challenges.models import Challenge, ChallengeAttachment, ChallengeCategory, Hint, HintAccess
from apps.events.models import Event
from apps.scoring import services as scoring
from common.exceptions import ApiError
from common.policy import (
    challenge_access_registrations,
    challenges_available,
    development_mode,
    ensure_participant_access,
)

ALLOWED_ATTACHMENT_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".zip", ".txt", ".md", ".csv", ".json", ".py", ".pcap", ".wav", ".log"}
BLOCKED_EXTENSIONS = {".exe", ".dll", ".bat", ".cmd", ".ps1", ".sh", ".js", ".php", ".jsp", ".html", ".htm", ".svg"}

BLOCK_REASONS = {
    "incorrect_content": "Incorrect challenge content",
    "broken_attachment": "Broken attachment",
    "incorrect_flag": "Incorrect flag",
    "security_issue": "Security issue",
    "under_review": "Challenge under review",
    "other": "Other",
}

CHALLENGE_HISTORY_FILTERS = {
    "ALL": None,
    "BLOCKED": ["challenge.blocked"],
    "UNBLOCKED": ["challenge.unblocked"],
    "CREATED": ["challenge.created"],
    "EDITED": [
        "challenge.updated",
        "challenge.repaired",
        "challenge.flag_changed",
        "challenge.attachment_uploaded",
        "challenge.attachment_removed",
        "challenge.hint_created",
        "challenge.hint_updated",
    ],
    "REPLACED": ["challenge.replaced"],
    "PUBLISHED": ["challenge.published"],
    "ARCHIVED": ["challenge.archived", "challenge.unpublished", "challenge.locked"],
}

CHALLENGE_HISTORY_LABELS = {
    "ALL": "All activity",
    "BLOCKED": "Blocked challenges",
    "UNBLOCKED": "Unblocked challenges",
    "CREATED": "Newly uploaded challenges",
    "EDITED": "Edited or repaired challenges",
    "REPLACED": "Replaced challenges",
    "PUBLISHED": "Published challenges",
    "ARCHIVED": "Archived or locked challenges",
}

CHALLENGE_ACTION_LABELS = {
    "challenge.created": "Challenge created",
    "challenge.updated": "Challenge edited",
    "challenge.repaired": "Challenge repaired",
    "challenge.published": "Challenge published",
    "challenge.unpublished": "Challenge moved to draft",
    "challenge.archived": "Challenge archived",
    "challenge.blocked": "Challenge blocked",
    "challenge.unblocked": "Challenge unblocked",
    "challenge.replaced": "Challenge replaced",
    "challenge.locked": "Challenge locked",
    "challenge.flag_changed": "Flag configuration changed",
    "challenge.attachment_uploaded": "Attachment added",
    "challenge.attachment_removed": "Attachment removed",
    "challenge.hint_created": "Hint added",
    "challenge.hint_updated": "Hint updated",
}


def _require_permission(actor, code: str) -> None:
    if actor is None or not getattr(actor, "is_authenticated", False):
        raise ApiError("NOT_AUTHENTICATED", "Authentication is required.", 401)
    if not actor.is_active or actor.account_status != User.AccountStatus.ACTIVE:
        raise ApiError("ACCOUNT_INACTIVE", "This account is not active.", 403)
    if not actor.has_permission(code):
        raise ApiError("FORBIDDEN", "You do not have permission to perform this action.", 403)
    if not actor.has_confirmed_mfa and not development_mode():
        raise ApiError("MFA_REQUIRED", "Multi-factor authentication is required for administrative access.", 403)


def _validation_error(fields: dict[str, list[str]]) -> ApiError:
    return ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": fields})


def hash_flag(flag: str) -> str:
    return hmac.new(settings.SECRET_KEY.encode(), flag.encode(), hashlib.sha256).hexdigest()


def normalize_flag(flag: str, *, case_sensitive: bool = False, trim_whitespace: bool = True) -> str:
    value = flag or ""
    if trim_whitespace:
        value = value.strip()
    if not case_sensitive:
        value = value.lower()
    return value


def flag_matches(challenge: Challenge, candidate: str) -> bool:
    if not challenge.flag_hash:
        return False
    normalized = normalize_flag(
        candidate,
        case_sensitive=challenge.case_sensitive_flag,
        trim_whitespace=challenge.trim_whitespace_flag,
    )
    return hmac.compare_digest(hash_flag(normalized), challenge.flag_hash)


def _unique_slug(event_id: int, title: str, exclude_pk=None) -> str:
    base = slugify(title)[:90] or "challenge"
    candidate = base
    counter = 2
    qs = Challenge.objects.filter(event_id=event_id)
    if exclude_pk:
        qs = qs.exclude(pk=exclude_pk)
    while qs.filter(slug=candidate).exists():
        candidate = f"{base[:88]}-{counter}"
        counter += 1
    return candidate


def challenge_public_metadata(challenge: Challenge) -> dict:
    return {
        "id": challenge.pk,
        "title": challenge.title,
        "category": challenge.category.name,
        "category_slug": challenge.category.slug,
        "difficulty": challenge.difficulty,
    }


def attachment_metadata(attachment: ChallengeAttachment) -> dict:
    return {
        "id": attachment.pk,
        "filename": attachment.original_name,
        "content_type": attachment.content_type,
        "size": attachment.size,
        "uploaded_at": attachment.uploaded_at.isoformat(),
    }


def hint_payload(hint: Hint, *, unlocked: bool, include_body: bool = False) -> dict:
    payload = {
        "id": hint.pk,
        "order": hint.order,
        "title": hint.title,
        "released": hint.released,
        "unlocked": unlocked,
    }
    if hint.released:
        payload["released_at"] = hint.released_at.isoformat() if hint.released_at else None
    if include_body or unlocked:
        payload["body"] = hint.body
    return payload


def effective_first_blood_bonus(challenge: Challenge) -> int:
    """Per-challenge bonus when configured, otherwise the competition setting."""
    if challenge.first_blood_bonus_points is not None:
        return int(challenge.first_blood_bonus_points)
    return int(getattr(challenge.event, "first_blood_bonus_points", 0) or 0)


def competitor_challenge_payload(challenge: Challenge, user) -> dict:
    from apps.accounts.services import avatar_url_for, avatar_variant_for

    first_blood_user = challenge.first_blood_user if challenge.first_blood_user_id else None
    accessed = set(HintAccess.objects.filter(user=user, hint__challenge=challenge).values_list("hint_id", flat=True))
    hints = [hint_payload(hint, unlocked=hint.pk in accessed) for hint in challenge.hints.filter(released=True)]
    payload = {
        "id": challenge.pk,
        "title": challenge.title,
        "slug": challenge.slug,
        "description": challenge.description,
        "category": challenge.category.name,
        "category_slug": challenge.category.slug,
        "difficulty": challenge.difficulty,
        "points_mode": challenge.points_mode,
        "current_points": scoring.current_points(challenge),
        "first_blood_bonus_points": effective_first_blood_bonus(challenge),
        "solve_count": challenge.solve_count,
        "attempt_count": int(getattr(challenge, "submission_count", 0) or 0),
        "hint_limit": challenge.hint_limit,
        "hints": hints,
        "attachments": [attachment_metadata(a) for a in challenge.attachments.filter(removed_at__isnull=True)],
        "solved": challenge.solves.filter(user=user).exists(),
        "published_at": challenge.created_at.isoformat() if challenge.created_at else None,
        "release_at": challenge.release_at.isoformat() if challenge.release_at else None,
        "first_blood_at": challenge.first_blood_at.isoformat() if challenge.first_blood_at else None,
        "first_blood_username": challenge.first_blood_user.username if challenge.first_blood_user_id else None,
        "first_blood_avatar_url": avatar_url_for(first_blood_user),
        "first_blood_avatar_variant": avatar_variant_for(first_blood_user),
    }
    return payload


def admin_challenge_payload(challenge: Challenge) -> dict:
    from apps.accounts.services import avatar_url_for, avatar_variant_for

    first_blood_user = challenge.first_blood_user if challenge.first_blood_user_id else None
    hints = [
        {
            "id": hint.pk,
            "order": hint.order,
            "title": hint.title,
            "body": hint.body,
            "released": hint.released,
            "released_at": hint.released_at.isoformat() if hint.released_at else None,
        }
        for hint in challenge.hints.all()
    ]
    return {
        "id": challenge.pk,
        "event_id": challenge.event_id,
        "title": challenge.title,
        "slug": challenge.slug,
        "description": challenge.description,
        "public_writeup": challenge.public_writeup,
        "solution_guide": challenge.solution_guide,
        "category": challenge.category.name,
        "category_slug": challenge.category.slug,
        "difficulty": challenge.difficulty,
        "points_mode": challenge.points_mode,
        "fixed_points": challenge.fixed_points,
        "first_blood_bonus_points": challenge.first_blood_bonus_points,
        "effective_first_blood_bonus_points": effective_first_blood_bonus(challenge),
        "initial_points": challenge.initial_points,
        "minimum_points": challenge.minimum_points,
        "decay_span": challenge.decay_span,
        "current_points": scoring.current_points(challenge),
        "state": challenge.state,
        "is_blocked": challenge.state == Challenge.State.BLOCKED,
        "blocked_at": challenge.blocked_at.isoformat() if challenge.blocked_at else None,
        "block_reason": challenge.block_reason,
        "blocked_by_username": challenge.blocked_by.username if challenge.blocked_by_id else None,
        "blocked_from_state": challenge.blocked_from_state,
        "replaces_id": challenge.replaces_id,
        "replaced_by_id": challenge.replacements.order_by("id").values_list("id", flat=True).first(),
        "replacement_note": challenge.replacement_note,
        "release_at": challenge.release_at.isoformat() if challenge.release_at else None,
        "lock_at": challenge.lock_at.isoformat() if challenge.lock_at else None,
        "locked_at": challenge.locked_at.isoformat() if challenge.locked_at else None,
        "is_locked": challenge.locked_at is not None or (challenge.lock_at is not None and challenge.lock_at <= timezone.now()),
        "order": challenge.order,
        "hint_limit": challenge.hint_limit,
        "case_sensitive_flag": challenge.case_sensitive_flag,
        "trim_whitespace_flag": challenge.trim_whitespace_flag,
        "flag_configured": bool(challenge.flag_hash),
        "solve_count": challenge.solve_count,
        "first_blood_at": challenge.first_blood_at.isoformat() if challenge.first_blood_at else None,
        "first_blood_username": challenge.first_blood_user.username if challenge.first_blood_user_id else None,
        "first_blood_avatar_url": avatar_url_for(first_blood_user),
        "first_blood_avatar_variant": avatar_variant_for(first_blood_user),
        "attachments": [attachment_metadata(a) for a in challenge.attachments.filter(removed_at__isnull=True)],
        "hints": hints,
        "created_at": challenge.created_at.isoformat(),
        "updated_at": challenge.updated_at.isoformat(),
    }


def _challenge_snapshot(challenge: Challenge) -> dict:
    return {
        "title": challenge.title,
        "description": challenge.description,
        "public_writeup": challenge.public_writeup,
        "solution_guide": challenge.solution_guide,
        "category": challenge.category.name,
        "category_slug": challenge.category.slug,
        "difficulty": challenge.difficulty,
        "points_mode": challenge.points_mode,
        "fixed_points": challenge.fixed_points,
        "first_blood_bonus_points": challenge.first_blood_bonus_points,
        "initial_points": challenge.initial_points,
        "minimum_points": challenge.minimum_points,
        "decay_span": challenge.decay_span,
        "state": challenge.state,
        "release_at": challenge.release_at.isoformat() if challenge.release_at else None,
        "lock_at": challenge.lock_at.isoformat() if challenge.lock_at else None,
        "hint_limit": challenge.hint_limit,
        "order": challenge.order,
        "case_sensitive_flag": challenge.case_sensitive_flag,
        "trim_whitespace_flag": challenge.trim_whitespace_flag,
        "flag_configured": bool(challenge.flag_hash),
        "replaces_id": challenge.replaces_id,
    }


def _clean_int(value, field, errors, *, minimum=0, allow_none=False):
    if value is None or value == "":
        if allow_none:
            return None
        errors.setdefault(field, []).append("This value is required.")
        return None
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        errors.setdefault(field, []).append("Enter an integer.")
        return None
    if parsed < minimum:
        errors.setdefault(field, []).append(f"Must be at least {minimum}.")
    return parsed


@transaction.atomic
def create_challenge(actor, data: dict, *, request=None) -> Challenge:
    _require_permission(actor, PermissionCode.CHALLENGE_MANAGE)
    errors = {}
    event = Event.objects.filter(pk=data.get("event_id")).first()
    if event is None:
        errors.setdefault("event_id", []).append("Unknown event.")
    title = " ".join((data.get("title") or "").split())
    if not title:
        errors.setdefault("title", []).append("Enter a challenge title.")
    category_reference = data.get("category")
    category = None
    if category_reference in (None, ""):
        errors.setdefault("category", []).append("Select an official challenge category.")
    else:
        category = normalize_category_reference(category_reference)
        if category is None:
            errors.setdefault("category", []).append("Unknown challenge category.")
    difficulty = data.get("difficulty") or Challenge.Difficulty.EASY
    if difficulty not in Challenge.Difficulty.values:
        errors.setdefault("difficulty", []).append("Unknown difficulty.")
    points_mode = data.get("points_mode") or Challenge.PointsMode.FIXED
    fixed_points = data.get("fixed_points", 100)
    first_blood_bonus = None
    if data.get("first_blood_bonus_points") not in (None, ""):
        first_blood_bonus = _clean_int(data.get("first_blood_bonus_points"), "first_blood_bonus_points", errors, minimum=0, allow_none=True)
    initial_points = data.get("initial_points", 500)
    minimum_points = data.get("minimum_points", 100)
    decay_span = data.get("decay_span", 50)
    errors.update(
        scoring.validate_scoring_params(
            points_mode=points_mode,
            fixed_points=fixed_points,
            initial_points=initial_points,
            minimum_points=minimum_points,
            decay_span=decay_span,
        )
    )
    hint_limit = _clean_int(data.get("hint_limit"), "hint_limit", errors, minimum=0, allow_none=True)
    order = _clean_int(data.get("order", 0), "order", errors, minimum=0)
    lock_at = None
    if data.get("lock_at") not in (None, ""):
        lock_at = _parse_datetime_value(data.get("lock_at"))
        if lock_at is None:
            errors.setdefault("lock_at", []).append("Enter a valid date and time.")
    if errors:
        raise _validation_error(errors)
    requested_state = (data.get("state") or Challenge.State.DRAFT)
    if isinstance(requested_state, str):
        requested_state = requested_state.strip().upper()
    if requested_state not in (Challenge.State.DRAFT, Challenge.State.PUBLISHED):
        raise _validation_error({"state": ["New challenges can be saved as draft or published."]})
    flag_value = data.get("flag")
    flag_hash = ""
    if flag_value not in (None, ""):
        if actor is None or not actor.has_permission(PermissionCode.CHALLENGE_FLAG):
            raise ApiError("FORBIDDEN", "You do not have permission to set challenge flags.", 403)
        case_sensitive = bool(data.get("case_sensitive_flag", False))
        trim_whitespace = bool(data.get("trim_whitespace_flag", True))
        normalized = normalize_flag(str(flag_value), case_sensitive=case_sensitive, trim_whitespace=trim_whitespace)
        if not normalized:
            raise _validation_error({"flag": ["Enter a flag."]})
        flag_hash = hash_flag(normalized)
    if requested_state == Challenge.State.PUBLISHED:
        publish_errors = {}
        if not flag_hash:
            publish_errors.setdefault("flag", []).append("Configure a flag before publishing.")
        if not (data.get("description") or "").strip():
            publish_errors.setdefault("description", []).append("Title and description are required before publishing.")
        if publish_errors:
            raise _validation_error(publish_errors)
    category_record = category_reference_for_event(event, category["slug"], create=True)
    challenge = Challenge.objects.create(
        event=event,
        title=title,
        slug=_unique_slug(event.pk, data.get("slug") or title),
        description=data.get("description", "") or "",
        public_writeup=data.get("public_writeup", "") or "",
        solution_guide=data.get("solution_guide", "") or "",
        category=category_record,
        difficulty=difficulty,
        points_mode=points_mode,
        fixed_points=int(fixed_points),
        first_blood_bonus_points=first_blood_bonus,
        initial_points=int(initial_points),
        minimum_points=int(minimum_points),
        decay_span=int(decay_span),
        state=requested_state,
        flag_hash=flag_hash,
        order=order,
        hint_limit=hint_limit,
        lock_at=lock_at,
        case_sensitive_flag=bool(data.get("case_sensitive_flag", False)),
        trim_whitespace_flag=bool(data.get("trim_whitespace_flag", True)),
        created_by=actor,
        updated_by=actor,
    )
    audit.record(
        actor=actor,
        action_code="challenge.created",
        target_type="challenge",
        target_id=challenge.pk,
        event_id=event.pk,
        reason=(data.get("reason") or "")[:255],
        request=request,
        after={
            "title": challenge.title,
            "category": challenge.category.name,
            "points_mode": challenge.points_mode,
            "state": challenge.state,
            "difficulty": challenge.difficulty,
            "fixed_points": challenge.fixed_points,
            "initial_points": challenge.initial_points,
            "flag_configured": bool(challenge.flag_hash),
        },
    )
    if requested_state == Challenge.State.PUBLISHED:
        audit.record(
            actor=actor,
            action_code="challenge.published",
            target_type="challenge",
            target_id=challenge.pk,
            event_id=event.pk,
            reason=(data.get("reason") or "")[:255],
            request=request,
            before={"state": Challenge.State.DRAFT, "title": challenge.title},
            after={"state": challenge.state, "title": challenge.title, "category": challenge.category.name},
        )
    return challenge


@transaction.atomic
def update_challenge(
    actor,
    challenge_id: int,
    data: dict,
    *,
    request=None,
    action_code: str = "challenge.updated",
    reason: str = "",
) -> Challenge:
    _require_permission(actor, PermissionCode.CHALLENGE_MANAGE)
    challenge = Challenge.objects.select_for_update().select_related("event", "category").filter(pk=challenge_id).first()
    if challenge is None:
        raise ApiError("NOT_FOUND", "Challenge not found.", 404)
    if challenge.event.state == Event.State.ARCHIVED:
        raise ApiError("EVENT_ARCHIVED", "Archived event challenges cannot be changed.", 409)
    before_snapshot = _challenge_snapshot(challenge)
    before = admin_challenge_payload(challenge)
    flag_value = data.get("flag")
    if flag_value not in (None, ""):
        if actor is None or not actor.has_permission(PermissionCode.CHALLENGE_FLAG):
            raise ApiError("FORBIDDEN", "You do not have permission to set challenge flags.", 403)
    if "state" in data and data["state"] == Challenge.State.BLOCKED:
        raise _validation_error({"state": ["Use the block action to block a challenge."]})
    if challenge.state == Challenge.State.BLOCKED and "state" in data and data["state"] not in (None, ""):
        raise _validation_error({"state": ["Unblock the challenge before changing its state."]})
    errors = {}
    for field in ("title", "description", "public_writeup", "solution_guide"):
        if field in data and data[field] is not None:
            value = str(data[field])
            if field == "title":
                value = " ".join(value.split())
                if not value:
                    errors.setdefault("title", []).append("Enter a challenge title.")
            setattr(challenge, field, value)
    if "category" in data and data["category"] is not None:
        category_item = normalize_category_reference(data["category"])
        if category_item is None:
            errors.setdefault("category", []).append("Unknown challenge category.")
        else:
            category_record = category_reference_for_event(challenge.event, category_item["slug"], create=True)
            if category_record is None:
                errors.setdefault("category", []).append("Unknown challenge category.")
            else:
                challenge.category = category_record
    if "slug" in data and data["slug"]:
        challenge.slug = _unique_slug(challenge.event_id, data["slug"], exclude_pk=challenge.pk)
    if "difficulty" in data and data["difficulty"] is not None:
        if data["difficulty"] not in Challenge.Difficulty.values:
            errors.setdefault("difficulty", []).append("Unknown difficulty.")
        else:
            challenge.difficulty = data["difficulty"]
    if "first_blood_bonus_points" in data:
        if data["first_blood_bonus_points"] in (None, ""):
            challenge.first_blood_bonus_points = None
        else:
            challenge.first_blood_bonus_points = _clean_int(
                data["first_blood_bonus_points"], "first_blood_bonus_points", errors, minimum=0, allow_none=True
            )
    for field in ("points_mode", "fixed_points", "initial_points", "minimum_points", "decay_span", "order", "hint_limit"):
        if field in data and field != "order":
            if field == "points_mode":
                challenge.points_mode = data[field]
            elif field == "hint_limit":
                challenge.hint_limit = _clean_int(data[field], "hint_limit", errors, minimum=0, allow_none=True)
            elif data[field] is not None:
                setattr(challenge, field, _clean_int(data[field], field, errors, minimum=0))
    if "order" in data and data["order"] is not None:
        challenge.order = _clean_int(data["order"], "order", errors, minimum=0) or 0
    for field in ("case_sensitive_flag", "trim_whitespace_flag"):
        if field in data:
            setattr(challenge, field, bool(data[field]))
    flag_changed = False
    if flag_value not in (None, ""):
        normalized = normalize_flag(
            str(flag_value),
            case_sensitive=challenge.case_sensitive_flag,
            trim_whitespace=challenge.trim_whitespace_flag,
        )
        if not normalized:
            errors.setdefault("flag", []).append("Enter a flag.")
        else:
            challenge.flag_hash = hash_flag(normalized)
            flag_changed = True
    if "release_at" in data:
        challenge.release_at = _parse_datetime_value(data["release_at"]) if data["release_at"] not in (None, "") else None
    previous_lock_at = challenge.lock_at
    if "lock_at" in data:
        raw_lock = data.get("lock_at")
        if raw_lock in (None, ""):
            challenge.lock_at = None
        else:
            parsed_lock = _parse_datetime_value(raw_lock)
            if parsed_lock is None:
                errors.setdefault("lock_at", []).append("Enter a valid date and time.")
            else:
                challenge.lock_at = parsed_lock
    if "state" in data and data["state"] is not None:
        if data["state"] not in Challenge.State.values:
            errors.setdefault("state", []).append("Unknown challenge state.")
        elif data["state"] == Challenge.State.PUBLISHED:
            if not challenge.flag_hash:
                errors.setdefault("flag", []).append("Configure a flag before publishing.")
            if not (challenge.title or "").strip() or not (challenge.description or "").strip():
                errors.setdefault("description", []).append("Title and description are required before publishing.")
        if not errors:
            challenge.state = data["state"]
    errors.update(
        scoring.validate_scoring_params(
            points_mode=challenge.points_mode,
            fixed_points=challenge.fixed_points,
            initial_points=challenge.initial_points,
            minimum_points=challenge.minimum_points,
            decay_span=challenge.decay_span,
        )
    )
    if errors:
        raise _validation_error(errors)
    challenge.updated_by = actor
    challenge.save()
    after_snapshot = _challenge_snapshot(challenge)
    changed_fields = sorted(
        field for field in after_snapshot if before_snapshot.get(field) != after_snapshot.get(field)
    )
    if flag_changed and "flag" not in changed_fields:
        changed_fields.append("flag")
        changed_fields.sort()
    state_changed = before_snapshot["state"] != challenge.state
    if action_code != "challenge.updated":
        audit_code = action_code
    elif state_changed and challenge.state == Challenge.State.PUBLISHED:
        audit_code = "challenge.published"
    elif state_changed and challenge.state == Challenge.State.DISABLED:
        audit_code = "challenge.archived"
    elif state_changed and challenge.state == Challenge.State.DRAFT:
        audit_code = "challenge.unpublished"
    else:
        audit_code = "challenge.updated"
    audit.record(
        actor=actor,
        action_code=audit_code,
        target_type="challenge",
        target_id=challenge.pk,
        event_id=challenge.event_id,
        reason=(reason or data.get("reason") or "")[:255],
        request=request,
        before=before_snapshot,
        after={**after_snapshot, "changed_fields": changed_fields},
    )
    _emit_challenge_update_notifications(challenge, before, previous_lock_at)
    return challenge


def _parse_datetime_value(value):
    if value is None or value == "":
        return None
    if hasattr(value, "tzinfo"):
        parsed = value
    else:
        try:
            parsed = parse_datetime(str(value))
        except (TypeError, ValueError):
            return None
    if parsed is None:
        return None
    if timezone.is_naive(parsed):
        parsed = timezone.make_aware(parsed, timezone.get_current_timezone())
    return parsed



def _require_active_attempt(*, user, challenge: Challenge, request=None) -> None:
    """Gate attachment downloads and flag submission on a server-recorded attempt.

    For downloadable challenges, participants must have an active timer attempt
    before they can receive files or submit a flag. A solved challenge still permits
    the participant to view its own history, but it does not reopen the solving window.
    """
    if not challenge.is_released:
        raise ApiError("CHALLENGE_NOT_AVAILABLE", "This challenge is not currently available.", 404)
    from apps.challenges import timers as timer_services
    from apps.challenges.models import ChallengeTimer

    timer = ChallengeTimer.objects.filter(user=user, challenge=challenge).first()
    status = timer_services.timer_status(timer)
    if status == "NOT_STARTED":
        raise ApiError(
            "CHALLENGE_NOT_STARTED",
            "You must start this challenge before downloading materials or submitting a flag. Use Start Challenge first.",
            409,
        )
    if status == "COMPLETED":
        raise ApiError(
            "CHALLENGE_ALREADY_SOLVED",
            "This challenge has already been solved. Materials are no longer available for this attempt.",
            409,
        )
    if status == "PAUSED":
        raise ApiError(
            "CHALLENGE_PAUSED",
            "This challenge timer is paused. Resume the challenge before continuing.",
            409,
        )


def start_challenge_attempt(user, challenge: Challenge, *, request=None) -> dict:
    """Frontend-facing Start Challenge action for downloadable challenges.

    Delegates to the timer service so the same server-recorded attempt is used
    for downloads, submissions and elapsed time display.
    """
    from apps.challenges import timers as timer_services

    return timer_services.start_challenge_attempt(user, challenge, request=request)


def _notify_new_category(challenge: Challenge) -> None:
    from apps.notifications import services as notifications

    event = challenge.event
    already_exists = (
        Challenge.objects.filter(
            event=event,
            state=Challenge.State.PUBLISHED,
            category_id=challenge.category_id,
        )
        .exclude(pk=challenge.pk)
        .exists()
    )
    if already_exists:
        return
    notifications.create_group_notification(
        event=event,
        category="CHALLENGES",
        title="New Challenge Category",
        message=(
            f"A new category, {challenge.category.name}, has been introduced in {event.name}. "
            "Visit the Challenges section to explore the new exercises."
        ),
        target_type="COMPETITORS",
        audience="COMPETITORS",
        action_url="/challenges",
        dedupe_key=f"challenge-category:{event.pk}:{challenge.category.slug}",
    )


def _emit_challenge_update_notifications(challenge: Challenge, before: dict, previous_lock_at) -> None:
    from apps.notifications import services as notifications

    event = challenge.event
    was_published = before.get("state") == Challenge.State.PUBLISHED
    now_published = challenge.state == Challenge.State.PUBLISHED
    if now_published and not was_published:
        notifications.create_group_notification(
            event=event,
            category="CHALLENGES",
            title="New Challenge Available",
            message=(
                f"A new {challenge.category.name} challenge, {challenge.title}, has been added to the competition. "
                "Visit the Challenges section to explore the new exercise and earn additional points."
            ),
            target_type="COMPETITORS",
            audience="COMPETITORS",
            action_url="/challenges",
            dedupe_key=f"challenge-published:{challenge.pk}",
        )
        _notify_new_category(challenge)
    elif was_published and now_published:
        material_fields = (
            "title",
            "description",
            "difficulty",
            "points_mode",
            "fixed_points",
            "initial_points",
            "minimum_points",
            "decay_span",
            "first_blood_bonus_points",
        )
        changed = [field for field in material_fields if before.get(field) != getattr(challenge, field)]
        if before.get("category") != challenge.category.name:
            changed.append("category")
        if changed:
            digest = hashlib.sha1(
                (
                    "|".join(f"{field}={getattr(challenge, field)}" for field in material_fields)
                    + f"|category={challenge.category.name}"
                ).encode()
            ).hexdigest()[:16]
            notifications.create_group_notification(
                event=event,
                category="CHALLENGES",
                title="Challenge Updated",
                message=(
                    f"Important details for {challenge.title} have been updated. "
                    "Review the challenge description and scoring before your next submission."
                ),
                target_type="COMPETITORS",
                audience="COMPETITORS",
                action_url=f"/challenges/{challenge.pk}",
                dedupe_key=f"challenge-updated:{challenge.pk}:{digest}",
            )
            if "category" in changed:
                _notify_new_category(challenge)
    if challenge.lock_at is not None and challenge.lock_at != previous_lock_at and challenge.locked_at is None and now_published:
        local_lock = timezone.localtime(challenge.lock_at)
        notifications.create_group_notification(
            event=event,
            category="CHALLENGES",
            title="Challenge Lock Scheduled",
            message=(
                f"{challenge.title} is scheduled to lock on {local_lock.strftime('%d %b %Y, %H:%M %Z')}. "
                "Submit your flag before the scheduled lock time."
            ),
            target_type="COMPETITORS",
            audience="COMPETITORS",
            action_url=f"/challenges/{challenge.pk}",
            dedupe_key=f"challenge-lock-scheduled:{challenge.pk}:{challenge.lock_at.isoformat()}",
        )


@transaction.atomic
def lock_challenge(actor, challenge_id: int, *, request=None) -> Challenge:
    from apps.notifications import services as notifications

    _require_permission(actor, PermissionCode.CHALLENGE_MANAGE)
    challenge = Challenge.objects.select_for_update().select_related("event").filter(pk=challenge_id).first()
    if challenge is None:
        raise ApiError("NOT_FOUND", "Challenge not found.", 404)
    if challenge.locked_at is not None:
        return challenge
    if challenge.state != Challenge.State.PUBLISHED:
        raise ApiError("CHALLENGE_NOT_PUBLISHED", "Only published challenges can be locked.", 409)
    now = timezone.now()
    challenge.locked_at = now
    challenge.updated_by = actor
    challenge.save(update_fields=["locked_at", "updated_by", "updated_at"])
    audit.record(
        actor=actor,
        action_code="challenge.locked",
        target_type="challenge",
        target_id=challenge.pk,
        event_id=challenge.event_id,
        request=request,
        after={"title": challenge.title, "locked_at": now.isoformat()},
    )
    notifications.create_group_notification(
        event=challenge.event,
        category="CHALLENGES",
        title="Challenge Locked",
        message=(
            f"{challenge.title} has been locked by the organisers and is no longer available for submissions."
        ),
        target_type="COMPETITORS",
        audience="COMPETITORS",
        action_url="/challenges",
        dedupe_key=f"challenge-locked:{challenge.pk}",
    )
    return challenge


@transaction.atomic
def block_challenge(actor, challenge_id: int, reason: str = "", *, request=None) -> Challenge:
    """Block a challenge so competitors cannot see or access it.

    Existing submissions, solves, ledger entries and timers stay untouched.
    """
    _require_permission(actor, PermissionCode.CHALLENGE_MANAGE)
    challenge = Challenge.objects.select_for_update().select_related("event").filter(pk=challenge_id).first()
    if challenge is None:
        raise ApiError("NOT_FOUND", "Challenge not found.", 404)
    if challenge.event.state == Event.State.ARCHIVED:
        raise ApiError("EVENT_ARCHIVED", "Archived event challenges cannot be changed.", 409)
    if challenge.state == Challenge.State.BLOCKED:
        return challenge
    if challenge.state not in (Challenge.State.PUBLISHED, Challenge.State.DRAFT):
        raise ApiError("CHALLENGE_NOT_BLOCKABLE", "Only published or draft challenges can be blocked.", 409)
    previous_state = challenge.state
    reason_code = (reason or "").strip()
    now = timezone.now()
    challenge.blocked_from_state = previous_state
    challenge.state = Challenge.State.BLOCKED
    challenge.blocked_at = now
    challenge.blocked_by = actor
    challenge.block_reason = reason_code[:255]
    challenge.updated_by = actor
    challenge.save(
        update_fields=[
            "state",
            "blocked_from_state",
            "blocked_at",
            "blocked_by",
            "block_reason",
            "updated_by",
            "updated_at",
        ]
    )
    audit.record(
        actor=actor,
        action_code="challenge.blocked",
        target_type="challenge",
        target_id=challenge.pk,
        event_id=challenge.event_id,
        reason=reason_code[:255],
        request=request,
        before={"title": challenge.title, "category": challenge.category.name, "state": previous_state},
        after={
            "title": challenge.title,
            "category": challenge.category.name,
            "state": Challenge.State.BLOCKED,
            "blocked_from_state": previous_state,
            "block_reason": reason_code[:255],
            "blocked_at": now.isoformat(),
        },
    )
    return challenge


@transaction.atomic
def unblock_challenge(actor, challenge_id: int, *, request=None) -> Challenge:
    """Restore a blocked challenge to its previous publication state."""
    _require_permission(actor, PermissionCode.CHALLENGE_MANAGE)
    challenge = Challenge.objects.select_for_update().select_related("event").filter(pk=challenge_id).first()
    if challenge is None:
        raise ApiError("NOT_FOUND", "Challenge not found.", 404)
    if challenge.event.state == Event.State.ARCHIVED:
        raise ApiError("EVENT_ARCHIVED", "Archived event challenges cannot be changed.", 409)
    if challenge.state != Challenge.State.BLOCKED:
        raise ApiError("CHALLENGE_NOT_BLOCKED", "Only blocked challenges can be unblocked.", 409)
    restore_state = challenge.blocked_from_state
    if restore_state not in (Challenge.State.DRAFT, Challenge.State.PUBLISHED, Challenge.State.DISABLED):
        restore_state = Challenge.State.DRAFT
    if restore_state == Challenge.State.PUBLISHED and not challenge.flag_hash:
        restore_state = Challenge.State.DRAFT
    challenge.state = restore_state
    challenge.blocked_at = None
    challenge.blocked_by = None
    challenge.block_reason = ""
    challenge.blocked_from_state = ""
    challenge.updated_by = actor
    challenge.save(
        update_fields=[
            "state",
            "blocked_at",
            "blocked_by",
            "block_reason",
            "blocked_from_state",
            "updated_by",
            "updated_at",
        ]
    )
    audit.record(
        actor=actor,
        action_code="challenge.unblocked",
        target_type="challenge",
        target_id=challenge.pk,
        event_id=challenge.event_id,
        request=request,
        before={"title": challenge.title, "state": Challenge.State.BLOCKED},
        after={"title": challenge.title, "category": challenge.category.name, "state": challenge.state},
    )
    return challenge


@transaction.atomic
def repair_challenge(actor, challenge_id: int, data: dict, *, request=None) -> Challenge:
    """Repair an existing challenge in place, keeping its identity and records."""
    payload = {key: value for key, value in data.items() if key != "reason"}
    return update_challenge(
        actor,
        challenge_id,
        payload,
        request=request,
        action_code="challenge.repaired",
        reason=data.get("reason", "") or "",
    )


@transaction.atomic
def replace_challenge(actor, challenge_id: int, data: dict, *, request=None) -> dict:
    """Replace a challenge with new content without rewriting historical results.

    * Without existing submissions or solves, the replacement is applied in
      place and the original challenge id is preserved.
    * With existing submissions or solves, a new challenge record is created
      and explicitly linked to the old one. The old challenge becomes archived
      (DISABLED) and all old solves, submissions and ledger entries stay as-is.
    """
    _require_permission(actor, PermissionCode.CHALLENGE_MANAGE)
    old = Challenge.objects.select_for_update().select_related("event", "category").filter(pk=challenge_id).first()
    if old is None:
        raise ApiError("NOT_FOUND", "Challenge not found.", 404)
    if old.event.state == Event.State.ARCHIVED:
        raise ApiError("EVENT_ARCHIVED", "Archived event challenges cannot be changed.", 409)
    reason = (data.get("reason") or "").strip()[:255]
    payload = {key: value for key, value in data.items() if key not in ("reason", "replaces_id")}
    payload["event_id"] = old.event_id
    has_history = old.solves.exists() or old.submissions.exists()
    if not has_history:
        updated = update_challenge(
            actor, old.pk, payload, request=request, action_code="challenge.replaced", reason=reason
        )
        return {
            "mode": "in_place",
            "challenge": updated,
            "previous_challenge": {"id": old.pk, "title": old.title, "state": old.state},
            "warnings": [],
        }
    old_state = old.state
    old_title = old.title
    requested_state = payload.get("state") or Challenge.State.DRAFT
    if isinstance(requested_state, str) and requested_state.strip().upper() == Challenge.State.BLOCKED:
        raise _validation_error({"state": ["Replacement challenges can be saved as draft or published."]})
    payload["state"] = requested_state
    new = create_challenge(actor, payload, request=request)
    new.replaces = old
    new.replacement_note = reason
    new.save(update_fields=["replaces", "replacement_note"])
    old.state = Challenge.State.DISABLED
    old.updated_by = actor
    old.save(update_fields=["state", "updated_by", "updated_at"])
    audit.record(
        actor=actor,
        action_code="challenge.replaced",
        target_type="challenge",
        target_id=old.pk,
        event_id=old.event_id,
        reason=reason,
        request=request,
        before={"id": old.pk, "title": old_title, "state": old_state, "solve_count": old.solve_count},
        after={
            "id": old.pk,
            "title": old_title,
            "state": Challenge.State.DISABLED,
            "replacement_id": new.pk,
            "replacement_title": new.title,
            "replacement_state": new.state,
            "history_preserved": True,
        },
    )
    return {
        "mode": "new_record",
        "challenge": new,
        "previous_challenge": {"id": old.pk, "title": old_title, "state": old.state},
        "warnings": [
            "This challenge has existing solves or submissions. A new challenge record was created, the old challenge was archived, and all historical scores were preserved without change."
        ],
    }


def challenge_history_payload(entry, *, titles: dict[int, str]) -> dict:
    after = entry.after_state or {}
    before = entry.before_state or {}
    challenge_id = None
    if entry.target_type == "challenge" and str(entry.target_id).isdigit():
        challenge_id = int(entry.target_id)
    elif after.get("challenge_id"):
        try:
            challenge_id = int(after["challenge_id"])
        except (TypeError, ValueError):
            challenge_id = None
    elif after.get("id"):
        try:
            challenge_id = int(after["id"])
        except (TypeError, ValueError):
            challenge_id = None
    title = (
        after.get("title")
        or before.get("title")
        or after.get("replacement_title")
        or titles.get(challenge_id)
        or ""
    )
    actor = entry.actor if entry.actor_id else None
    return {
        "id": entry.pk,
        "action_code": entry.action_code,
        "action_label": CHALLENGE_ACTION_LABELS.get(entry.action_code, entry.action_code),
        "challenge_id": challenge_id,
        "challenge_title": title,
        "actor": (
            {
                "id": actor.pk,
                "username": actor.username,
                "full_name": actor.full_name,
            }
            if actor is not None
            else None
        ),
        "reason": entry.reason,
        "created_at": entry.created_at.isoformat(),
        "before": before or None,
        "after": after or None,
        "event_id": entry.event_id,
    }


@transaction.atomic
def bulk_publish_challenges(actor, data: dict, *, request=None) -> list[Challenge]:
    from apps.notifications import services as notifications

    _require_permission(actor, PermissionCode.CHALLENGE_MANAGE)
    raw_ids = data.get("challenge_ids") or data.get("ids") or []
    if not isinstance(raw_ids, (list, tuple)) or not raw_ids:
        raise _validation_error({"challenge_ids": ["Choose at least one challenge to publish."]})
    try:
        ids = sorted({int(value) for value in raw_ids})
    except (TypeError, ValueError):
        raise _validation_error({"challenge_ids": ["Challenge ids must be numbers."]})
    challenges = list(
        Challenge.objects.select_for_update().select_related("event", "category").filter(pk__in=ids).order_by("id")
    )
    if len(challenges) != len(ids):
        raise ApiError("NOT_FOUND", "One or more challenges were not found.", 404)
    event_ids = {item.event_id for item in challenges}
    if len(event_ids) != 1:
        raise _validation_error({"challenge_ids": ["Challenges must belong to the same event."]})
    event = challenges[0].event
    if event.state == Event.State.ARCHIVED:
        raise ApiError("EVENT_ARCHIVED", "Archived event challenges cannot be changed.", 409)
    before_categories = set(
        Challenge.objects.filter(event=event, state=Challenge.State.PUBLISHED).values_list("category__name", flat=True)
    )
    newly_published: list[Challenge] = []
    errors = {}
    for challenge in challenges:
        if challenge.state == Challenge.State.PUBLISHED:
            continue
        if not challenge.flag_hash:
            errors.setdefault(f"challenge_{challenge.pk}", []).append(f"{challenge.title}: configure a flag before publishing.")
        if not (challenge.title or "").strip() or not (challenge.description or "").strip():
            errors.setdefault(f"challenge_{challenge.pk}", []).append(f"{challenge.title}: title and description are required.")
        newly_published.append(challenge)
    if errors:
        raise _validation_error(errors)
    if not newly_published:
        return challenges
    for challenge in newly_published:
        before_state = challenge.state
        challenge.state = Challenge.State.PUBLISHED
        challenge.updated_by = actor
        challenge.save(update_fields=["state", "updated_by", "updated_at"])
        audit.record(
            actor=actor,
            action_code="challenge.published",
            target_type="challenge",
            target_id=challenge.pk,
            event_id=challenge.event_id,
            request=request,
            before={"state": before_state},
            after={"state": challenge.state, "title": challenge.title, "category": challenge.category.name},
        )
    digest = hashlib.sha1(",".join(str(item.pk) for item in newly_published).encode()).hexdigest()[:16]
    titles = ", ".join(item.title for item in newly_published[:8])
    suffix = f" and {len(newly_published) - 8} more" if len(newly_published) > 8 else ""
    notifications.create_group_notification(
        event=event,
        category="CHALLENGES",
        title="New Challenges Uploaded",
        message=(
            f"{len(newly_published)} new challenge{'s' if len(newly_published) != 1 else ''} "
            f"have been added to the competition: {titles}{suffix}. "
            "Visit the Challenges section to explore the new exercises and earn additional points."
        ),
        target_type="COMPETITORS",
        audience="COMPETITORS",
        action_url="/challenges",
        dedupe_key=f"challenges-bulk-published:{event.pk}:{digest}",
    )
    new_categories = {}
    for item in newly_published:
        if item.category.name not in before_categories:
            new_categories[item.category.name] = item.category
    for name in sorted(new_categories):
        category = new_categories[name]
        notifications.create_group_notification(
            event=event,
            category="CHALLENGES",
            title="New Challenge Category",
            message=(
                f"A new category, {name}, has been introduced in {event.name}. "
                "Visit the Challenges section to explore the new exercises."
            ),
            target_type="COMPETITORS",
            audience="COMPETITORS",
            action_url="/challenges",
            dedupe_key=f"challenge-category:{event.pk}:{category.slug}",
        )
    return challenges


def _validate_attachment(uploaded) -> tuple[str, bytes]:
    if uploaded is None:
        raise _validation_error({"file": ["Choose a file to upload."]})
    original = os.path.basename((uploaded.name or "").replace("\\", "/"))
    ext = os.path.splitext(original)[1].lower()
    if ext in BLOCKED_EXTENSIONS or ext not in ALLOWED_ATTACHMENT_EXTENSIONS:
        raise _validation_error({"file": ["This file type is not allowed."]})
    if uploaded.size > settings.CHALLENGE_ATTACHMENT_MAX_BYTES:
        raise _validation_error({"file": ["The file is too large."]})
    if uploaded.size <= 0:
        raise _validation_error({"file": ["The file is empty."]})
    uploaded.seek(0)
    head = uploaded.read(2048)
    uploaded.seek(0)
    lower = head.lower()
    valid = True
    if ext == ".pdf":
        valid = head.startswith(b"%PDF")
    elif ext == ".png":
        valid = head.startswith(b"\x89PNG\r\n\x1a\n")
    elif ext in (".jpg", ".jpeg"):
        valid = head.startswith(b"\xff\xd8\xff")
    elif ext == ".gif":
        valid = head.startswith((b"GIF87a", b"GIF89a"))
    elif ext == ".webp":
        valid = head.startswith(b"RIFF") and head[8:12] == b"WEBP"
    elif ext == ".zip":
        valid = head.startswith(b"PK")
    elif ext in (".txt", ".md", ".csv", ".json", ".py", ".pcap", ".log"):
        valid = b"\x00" not in head
    if not valid or any(part in lower for part in (b"<script", b"javascript:")):
        raise _validation_error({"file": ["The file contents do not match a safe allowed file."]})
    return original, head


@transaction.atomic
def add_attachment(actor, challenge_id: int, uploaded, *, request=None) -> ChallengeAttachment:
    _require_permission(actor, PermissionCode.CHALLENGE_FILE)
    challenge = Challenge.objects.select_related("event").filter(pk=challenge_id).first()
    if challenge is None:
        raise ApiError("NOT_FOUND", "Challenge not found.", 404)
    if challenge.event.state == Event.State.ARCHIVED:
        raise ApiError("EVENT_ARCHIVED", "Archived event challenges cannot receive files.", 409)
    original, _ = _validate_attachment(uploaded)
    uploaded.seek(0)
    digest = hashlib.sha256(uploaded.read()).hexdigest()
    uploaded.seek(0)
    ext = os.path.splitext(original)[1].lower()
    safe_name = f"{uuid.uuid4().hex}{ext}"
    attachment = ChallengeAttachment(
        challenge=challenge,
        original_name=original[:255],
        content_type=(getattr(uploaded, "content_type", "") or "application/octet-stream")[:100],
        size=uploaded.size,
        sha256=digest,
        uploaded_by=actor,
    )
    attachment.file.save(safe_name, uploaded, save=False)
    attachment.save()
    audit.record(
        actor=actor,
        action_code="challenge.attachment_uploaded",
        target_type="challenge_attachment",
        target_id=attachment.pk,
        event_id=challenge.event_id,
        request=request,
        after={
            "challenge_id": challenge.pk,
            "challenge_title": challenge.title,
            "filename": original,
            "size": attachment.size,
            "sha256": digest,
        },
    )
    return attachment


def _attachment_can_be_downloaded(user, challenge: Challenge, attempt_must_be_running: bool = True) -> ChallengeAttachment:
    """Return the requested attachment after enforcing attempt gates.

    This is the authoritative gate for downloadable challenge material. It is
    used by the attachment download view so that files are not served before a

 participant has started their server-recorded attempt.
    """
    if attempt_must_be_running:
        _require_active_attempt(user=user, challenge=challenge)
    return challenge


@transaction.atomic
def remove_attachment(actor, challenge_id: int, attachment_id: int, *, request=None) -> None:
    _require_permission(actor, PermissionCode.CHALLENGE_FILE)
    attachment = ChallengeAttachment.objects.select_for_update().filter(pk=attachment_id, challenge_id=challenge_id).first()
    if attachment is None or attachment.removed_at is not None:
        raise ApiError("NOT_FOUND", "Attachment not found.", 404)
    if attachment.file:
        try:
            attachment.file.delete(save=False)
        except OSError:
            pass
    attachment.removed_at = timezone.now()
    attachment.file = ""
    attachment.save(update_fields=["removed_at", "file"])
    audit.record(
        actor=actor,
        action_code="challenge.attachment_removed",
        target_type="challenge_attachment",
        target_id=attachment.pk,
        event_id=attachment.challenge.event_id,
        request=request,
        before={
            "challenge_id": attachment.challenge_id,
            "challenge_title": attachment.challenge.title,
            "filename": attachment.original_name,
        },
        after={
            "challenge_id": attachment.challenge_id,
            "challenge_title": attachment.challenge.title,
            "attachment_id": attachment.pk,
            "filename": attachment.original_name,
            "removed": True,
        },
    )


@transaction.atomic
def set_flag(actor, challenge_id: int, flag: str, *, reason: str = "", request=None) -> Challenge:
    _require_permission(actor, PermissionCode.CHALLENGE_FLAG)
    challenge = Challenge.objects.select_for_update().filter(pk=challenge_id).first()
    if challenge is None:
        raise ApiError("NOT_FOUND", "Challenge not found.", 404)
    normalized = normalize_flag(flag, case_sensitive=challenge.case_sensitive_flag, trim_whitespace=challenge.trim_whitespace_flag)
    if not normalized:
        raise _validation_error({"flag": ["Enter a flag."]})
    was_configured = bool(challenge.flag_hash)
    challenge.flag_hash = hash_flag(normalized)
    challenge.updated_by = actor
    challenge.save(update_fields=["flag_hash", "updated_by", "updated_at"])
    audit.record(
        actor=actor,
        action_code="challenge.flag_changed",
        target_type="challenge",
        target_id=challenge.pk,
        event_id=challenge.event_id,
        reason=reason,
        request=request,
        before={"title": challenge.title, "flag_configured": was_configured},
        after={"title": challenge.title, "flag_configured": True},
    )
    return challenge


@transaction.atomic
def create_hint(actor, challenge_id: int, data: dict, *, request=None) -> Hint:
    _require_permission(actor, PermissionCode.HINT_MANAGE)
    challenge = Challenge.objects.select_related("event").filter(pk=challenge_id).first()
    if challenge is None:
        raise ApiError("NOT_FOUND", "Challenge not found.", 404)
    errors = {}
    title = " ".join((data.get("title") or "").split())
    body = (data.get("body") or "").strip()
    if not title:
        errors.setdefault("title", []).append("Enter a hint title.")
    if not body:
        errors.setdefault("body", []).append("Enter hint text.")
    order = _clean_int(data.get("order", 1), "order", errors, minimum=1)
    if errors:
        raise _validation_error(errors)
    if Hint.objects.filter(challenge=challenge, order=order).exists():
        raise _validation_error({"order": ["A hint with this order already exists."]})
    released = bool(data.get("released", False))
    hint = Hint.objects.create(
        challenge=challenge,
        order=order,
        title=title,
        body=body,
        released=released,
        released_at=timezone.now() if released else None,
        created_by=actor,
    )
    audit.record(
        actor=actor,
        action_code="challenge.hint_created",
        target_type="hint",
        target_id=hint.pk,
        event_id=challenge.event_id,
        request=request,
        after={
            "challenge_id": challenge.pk,
            "challenge_title": challenge.title,
            "hint_id": hint.pk,
            "hint_title": hint.title,
            "order": hint.order,
            "released": hint.released,
        },
    )
    return hint


@transaction.atomic
def update_hint(actor, hint_id: int, data: dict, *, request=None) -> Hint:
    _require_permission(actor, PermissionCode.HINT_MANAGE)
    hint = Hint.objects.select_for_update().select_related("challenge").filter(pk=hint_id).first()
    if hint is None:
        raise ApiError("NOT_FOUND", "Hint not found.", 404)
    errors = {}
    if "title" in data:
        title = " ".join((data.get("title") or "").split())
        if not title:
            errors.setdefault("title", []).append("Enter a hint title.")
        else:
            hint.title = title
    if "body" in data:
        body = (data.get("body") or "").strip()
        if not body:
            errors.setdefault("body", []).append("Enter hint text.")
        else:
            hint.body = body
    if "order" in data:
        order = _clean_int(data.get("order"), "order", errors, minimum=1)
        if order and Hint.objects.filter(challenge_id=hint.challenge_id, order=order).exclude(pk=hint.pk).exists():
            errors.setdefault("order", []).append("A hint with this order already exists.")
        elif order:
            hint.order = order
    if "released" in data:
        hint.released = bool(data["released"])
        hint.released_at = hint.released_at or timezone.now() if hint.released else None
    if errors:
        raise _validation_error(errors)
    hint.save()
    audit.record(
        actor=actor,
        action_code="challenge.hint_updated",
        target_type="hint",
        target_id=hint.pk,
        event_id=hint.challenge.event_id,
        request=request,
        after={
            "challenge_id": hint.challenge_id,
            "challenge_title": hint.challenge.title,
            "hint_id": hint.pk,
            "hint_title": hint.title,
            "released": hint.released,
        },
    )
    return hint


def _approved_challenger(user, event: Event | None = None):
    """Resolve the registration that authorises challenge participation.

    Administrator approval is not a prerequisite: a completed competitor
    registration (including one still under review) is enough. Guests,
    rejected, cancelled and expired registrations stay excluded.
    """
    if user.account_category == User.AccountCategory.GUEST and not development_mode():
        raise ApiError("FORBIDDEN", "Guests cannot access challenge content.", 403)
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
                "You need an active challenger registration for this competition to access challenges.",
                403,
            )
        raise ApiError(
            "FORBIDDEN",
            "You need an active challenger registration to access challenges.",
            403,
        )
    return registration


def released_challenge_queryset(event: Event, *, now=None):
    from django.db.models import Count

    now = now or timezone.now()
    return (
        Challenge.objects.filter(
            event=event,
            state=Challenge.State.PUBLISHED,
        )
        .filter(models_q_release(now))
        .select_related("event", "first_blood_user", "category")
        .annotate(submission_count=Count("submissions", distinct=True))
        .prefetch_related("hints", "attachments")
        .order_by("category__order", "order", "id")
    )


def released_challenges_for_user(user, event: Event | None = None):
    registration = _approved_challenger(user, event=event)
    event = registration.event
    if not challenges_available(event):
        raise ApiError("COMPETITION_NOT_ACTIVE", "Challenges are not available for this event.", 409)
    return registration, list(released_challenge_queryset(event))


def challenge_list_summary(challenges, *, user) -> dict:
    solved = 0
    if challenges and user is not None and getattr(user, "is_authenticated", False):
        from apps.submissions.models import Solve

        solved = Solve.objects.filter(
            user=user,
            challenge_id__in=[item.pk for item in challenges],
        ).count()
    total = len(challenges)
    return {"total": total, "solved": solved, "unsolved": max(0, total - solved)}


POINTS_RANGES = {
    "0-150": (0, 150),
    "151-250": (151, 250),
    "251-350": (251, 350),
    "351-450": (351, 450),
    "451+": (451, None),
}
DIFFICULTY_SORT_ORDER = {"EASY": 1, "MEDIUM": 2, "HARD": 3, "INSANE": 4, "EXPERT": 5}


def filtered_released_challenges(challenges, *, user, params):
    """Apply server-side category, search, status, points and sort filters."""
    from django.db.models import Q

    category_ref = params.get("category")
    if category_ref not in (None, "", "ALL", "all"):
        category_item = normalize_category_reference(category_ref)
        if category_item is None:
            raise _validation_error({"category": ["Unknown challenge category."]})
        challenges = challenges.filter(category__slug=category_item["slug"])

    difficulty = params.get("difficulty")
    if difficulty not in (None, "", "ALL", "all"):
        if difficulty not in Challenge.Difficulty.values:
            raise _validation_error({"difficulty": ["Unknown difficulty filter."]})
        challenges = challenges.filter(difficulty=difficulty)

    status = (params.get("status") or params.get("solved") or "").strip().upper()
    if status in ("SOLVED", "TRUE", "1"):
        challenges = challenges.filter(solves__user=user).distinct()
    elif status in ("UNSOLVED", "FALSE", "0", "INCOMPLETE"):
        challenges = challenges.exclude(solves__user=user)
    elif status not in ("", "ALL"):
        raise _validation_error({"status": ["Unknown challenge status filter."]})

    search = (params.get("search") or params.get("q") or "").strip()
    if search:
        challenges = challenges.filter(
            Q(title__icontains=search)
            | Q(description__icontains=search)
            | Q(category__name__icontains=search)
            | Q(category__slug__icontains=search)
        )

    items = list(challenges)
    points = (params.get("points") or "ALL").strip()
    if points not in ("ALL", ""):
        if points not in POINTS_RANGES:
            raise _validation_error({"points": ["Unknown points range."]})
        low, high = POINTS_RANGES[points]
        items = [
            item
            for item in items
            if scoring.current_points(item) >= low and (high is None or scoring.current_points(item) <= high)
        ]

    sort = (params.get("sort") or "DEFAULT").strip().upper()
    if sort == "POINTS_DESC":
        items.sort(key=lambda item: (-scoring.current_points(item), item.title))
    elif sort == "POINTS_ASC":
        items.sort(key=lambda item: (scoring.current_points(item), item.title))
    elif sort == "DIFFICULTY":
        items.sort(key=lambda item: (DIFFICULTY_SORT_ORDER.get(item.difficulty, 99), scoring.current_points(item), item.title))
    elif sort == "POPULARITY":
        items.sort(key=lambda item: (-(item.submission_count or 0), -item.solve_count, item.title))
    elif sort == "SOLVES":
        items.sort(key=lambda item: (-item.solve_count, item.title))
    elif sort == "TITLE":
        items.sort(key=lambda item: item.title)
    elif sort not in ("", "DEFAULT"):
        raise _validation_error({"sort": ["Unknown challenge sort order."]})
    return items


def models_q_release(now):
    from django.db.models import Q

    return (
        (Q(release_at__isnull=True) | Q(release_at__lte=now))
        & Q(locked_at__isnull=True)
        & (Q(lock_at__isnull=True) | Q(lock_at__gt=now))
    )


def get_released_challenge(user, challenge_id: int):
    # Check the base role/approval state first so unauthorised users cannot probe challenge ids.
    base_registration = _approved_challenger(user)
    candidate = Challenge.objects.select_related("event", "category").filter(pk=challenge_id).first()
    if candidate is None:
        raise ApiError("NOT_FOUND", "Challenge not found.", 404)
    if candidate.event_id == base_registration.event_id:
        registration = base_registration
    else:
        registration = _approved_challenger(user, event=candidate.event)
    event = registration.event
    if not challenges_available(event):
        raise ApiError("COMPETITION_NOT_ACTIVE", "Challenges are not available for this event.", 409)
    if (
        candidate.state != Challenge.State.PUBLISHED
        or not candidate.is_released
    ):
        raise ApiError("NOT_FOUND", "Challenge not found.", 404)
    if not hasattr(candidate, "submission_count"):
        candidate.submission_count = candidate.submissions.count()
    candidate = Challenge.objects.select_related("event", "first_blood_user", "category").prefetch_related("hints", "attachments").get(pk=candidate.pk)
    candidate.submission_count = candidate.submissions.count()
    return registration, candidate


@transaction.atomic
def unlock_hint(actor, challenge_id: int, hint_id: int, *, request=None) -> Hint:
    _, challenge = get_released_challenge(actor, challenge_id)
    hint = Hint.objects.filter(pk=hint_id, challenge=challenge, released=True).first()
    if hint is None:
        raise ApiError("NOT_FOUND", "Hint not found.", 404)
    existing = HintAccess.objects.filter(user=actor, hint=hint).first()
    if existing:
        return hint
    if challenge.hint_limit is not None:
        accessed = HintAccess.objects.filter(user=actor, hint__challenge=challenge).count()
        if accessed >= challenge.hint_limit:
            raise ApiError("HINT_LIMIT_REACHED", "You have reached the hint access limit for this challenge.", 403)
    HintAccess.objects.create(user=actor, hint=hint)
    audit.record(
        actor=actor,
        action_code="hint.accessed",
        target_type="hint",
        target_id=hint.pk,
        event_id=challenge.event_id,
        request=request,
        after={"challenge_id": challenge.pk, "free": True},
    )
    return hint


def challenge_categories_payload(challenges: list[Challenge], user) -> list[dict]:
    """Category names, descriptions, challenge counts and participant completion."""
    solved_ids = set()
    if user is not None and getattr(user, "is_authenticated", False):
        from apps.submissions.models import Solve

        challenge_ids = [challenge.pk for challenge in challenges]
        solved_ids = set(
            Solve.objects.filter(user=user, challenge_id__in=challenge_ids).values_list("challenge_id", flat=True)
        )
    counts: dict[str, int] = {}
    solved_counts: dict[str, int] = {}
    points: dict[str, int] = {}
    for challenge in challenges:
        category_name = challenge.category.name
        counts[category_name] = counts.get(category_name, 0) + 1
        points[category_name] = points.get(category_name, 0) + scoring.current_points(challenge)
        if challenge.pk in solved_ids:
            solved_counts[category_name] = solved_counts.get(category_name, 0) + 1
    payload = []
    for index, item in enumerate(CATEGORY_DEFINITIONS):
        name = item["name"]
        count = counts.get(name, 0)
        solved = solved_counts.get(name, 0)
        payload.append(
            {
                "order": index,
                "slug": item["slug"],
                "name": name,
                "description": item["description"],
                "challenge_count": count,
                "solved_count": solved,
                "completion_percent": round((solved / count) * 100) if count else 0,
                "points_total": points.get(name, 0),
            }
        )
    return payload


def public_metadata_for_event(event: Event) -> list[dict]:
    now = timezone.now()
    challenges = (
        Challenge.objects.filter(event=event, state=Challenge.State.PUBLISHED)
        .filter(models_q_release(now))
        .select_related("category")
        .order_by("category__order", "category__name", "order", "id")
    )
    return [challenge_public_metadata(challenge) for challenge in challenges]


@transaction.atomic
def archive_event_attachments(event: Event) -> int:
    now = timezone.now()
    removed = 0
    for attachment in ChallengeAttachment.objects.select_for_update().filter(
        challenge__event=event, removed_at__isnull=True
    ):
        if attachment.file:
            try:
                attachment.file.delete(save=False)
            except OSError:
                pass
        attachment.file = ""
        attachment.removed_at = now
        attachment.save(update_fields=["file", "removed_at"])
        removed += 1
    return removed
