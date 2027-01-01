"""Notification delivery, read state, preferences and scheduled reminders.

Shared notification content is stored once in ``announcements.Announcement``.
Each recipient gets one ``Notification`` row that stores delivery and read state.
Personal notifications keep their content inline because they have one recipient.
"""

import hashlib
import logging

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.notifications import events as stream_events
from apps.notifications.models import Notification, NotificationPreference

logger = logging.getLogger(__name__)

ESSENTIAL_CATEGORIES = {
    Notification.Category.ACCOUNT,
    Notification.Category.SECURITY,
    Notification.Category.COMPETITION,
}
OPTIONAL_CATEGORIES = {
    Notification.Category.CHALLENGES,
    Notification.Category.ANNOUNCEMENT,
    Notification.Category.LEADERBOARD,
    Notification.Category.CERTIFICATES,
    Notification.Category.PROGRESSION,
}
REMINDER_WINDOW_SECONDS = 30 * 60


def category_for_kind(kind: str) -> str:
    if kind in Notification.Category.values:
        return kind
    if kind in {
        Notification.Kind.FIRST_BLOOD_ANNOUNCEMENT,
        Notification.Kind.CHALLENGE_SOLVED,
        Notification.Kind.SOLVE_MILESTONE,
    }:
        return Notification.Category.CHALLENGES
    if kind in {
        Notification.Kind.PROGRESSION_LEVEL_UP,
        Notification.Kind.PROGRESSION_TIER_UP,
        Notification.Kind.ACHIEVEMENT_UNLOCKED,
        Notification.Kind.FIRST_BLOOD,
    }:
        return Notification.Category.PROGRESSION
    if kind in {Notification.Kind.APPLICATION_RECEIVED, Notification.Kind.ANNOUNCEMENT}:
        return Notification.Category.ACCOUNT if kind == Notification.Kind.APPLICATION_RECEIVED else Notification.Category.ANNOUNCEMENT
    return Notification.Category.ACCOUNT


def notify(
    *,
    user,
    event=None,
    kind: str,
    title: str,
    message: str,
    data: dict | None = None,
    category: str | None = None,
    action_url: str | None = None,
    dedupe_key: str | None = None,
) -> Notification:
    if dedupe_key:
        existing = Notification.objects.filter(dedupe_key=dedupe_key).first()
        if existing is not None:
            return existing
    payload_data = dict(data or {})
    if action_url:
        payload_data["action_url"] = action_url
    resolved_category = category if category in Notification.Category.values else category_for_kind(kind)
    notification = Notification.objects.create(
        user=user,
        event=event,
        kind=kind,
        category=resolved_category,
        title=title[:180],
        message=message,
        data=payload_data,
        dedupe_key=dedupe_key,
    )
    schedule_created_dispatch([(notification.user_id, notification.pk)])
    return notification


def _sender_avatar_fields(user) -> dict:
    if user is None:
        return {}
    from apps.accounts.services import avatar_url_for, avatar_variant_for

    return {
        "avatar_url": avatar_url_for(user),
        "avatar_variant": avatar_variant_for(user),
    }


def _announcement_payload_fields(announcement) -> dict:
    sender = None
    if announcement.author_id and announcement.source == "ADMIN":
        author = announcement.author
        sender = {
            "id": announcement.author_id,
            "name": author.full_name or author.username,
            "username": author.username,
            **_sender_avatar_fields(author),
        }
    return {
        "title": announcement.title,
        "message": announcement.body,
        "category": announcement.category,
        "kind": announcement.category,
        "action_url": announcement.action_url,
        "destination": announcement.action_url,
        "sender": sender,
        "published_at": announcement.published_at.isoformat() if announcement.published_at else None,
        "announcement_id": announcement.pk,
        "data": {
            "announcement_id": announcement.pk,
            "event_slug": announcement.event.slug if announcement.event_id else None,
            "category": announcement.category,
            "source": announcement.source,
        },
    }


def notification_payload(notification: Notification) -> dict:
    announcement = notification.announcement if notification.announcement_id else None
    event = None
    if announcement is not None and announcement.event_id:
        event = {"id": announcement.event_id, "name": announcement.event.name, "slug": announcement.event.slug}
    elif notification.event_id and notification.event:
        event = {"id": notification.event_id, "name": notification.event.name, "slug": notification.event.slug}

    if announcement is not None:
        shared = _announcement_payload_fields(announcement)
        message = shared["message"]
        title = shared["title"]
        category = shared["category"]
        action_url = shared["action_url"]
        sender = shared["sender"]
        published_at = shared["published_at"]
        data = {**shared["data"], **(notification.data or {})}
        announcement_id = announcement.pk
    else:
        title = notification.title
        message = notification.message
        category = notification.category if notification.category in Notification.Category.values else category_for_kind(notification.kind)
        action_url = (notification.data or {}).get("action_url") or (notification.data or {}).get("destination") or ""
        sender = (notification.data or {}).get("sender")
        if isinstance(sender, dict) and sender.get("id") and "avatar_variant" not in sender:
            from apps.accounts.models import User

            sender_user = User.objects.filter(pk=sender["id"]).first()
            if sender_user is not None:
                sender = {**sender, **_sender_avatar_fields(sender_user)}
        published_at = notification.created_at.isoformat()
        data = dict(notification.data or {})
        announcement_id = None

    return {
        "id": notification.pk,
        "kind": category,
        "category": category,
        "title": title,
        "message": message,
        "action_url": action_url,
        "destination": action_url,
        "sender": sender,
        "published_at": published_at,
        "announcement_id": announcement_id,
        "data": data,
        "event": event,
        "read": notification.read_at is not None,
        "read_at": notification.read_at.isoformat() if notification.read_at else None,
        "created_at": notification.created_at.isoformat(),
    }


def latest_notification_id(user_id: int) -> int:
    value = (
        Notification.objects.filter(user_id=user_id)
        .order_by("-id")
        .values_list("id", flat=True)
        .first()
    )
    return int(value or 0)


def base_queryset_for_user(user):
    return base_queryset_for_user_id(user.pk)


def base_queryset_for_user_id(user_id: int):
    return Notification.objects.filter(user_id=user_id).select_related(
        "event", "announcement", "announcement__author", "announcement__event"
    )


def unread_count_for_user_id(user_id: int) -> int:
    return Notification.objects.filter(user_id=user_id, read_at__isnull=True).count()


def _publish_created_notifications(records: list[tuple[int, int]]) -> None:
    """Publish committed notification rows only to users with open streams."""
    for user_id, notification_id in records:
        if not stream_events.hub.has_subscribers(user_id):
            continue
        notification = base_queryset_for_user_id(user_id).filter(pk=notification_id).first()
        if notification is None:
            continue
        payload = notification_payload(notification)
        stream_events.hub.publish_event(
            user_id,
            "notification.created",
            {
                "notification": payload,
                "unread_count": unread_count_for_user_id(user_id),
            },
            event_id=notification.pk,
        )


def schedule_created_dispatch(records: list[tuple[int, int]]) -> None:
    """Schedule event publication after the surrounding transaction commits."""
    if not records:
        return
    unique_records = list(dict.fromkeys(records))
    transaction.on_commit(lambda: _publish_created_notifications(unique_records))


def notifications_for_user(user, *, filter_name: str | None = None, category: str | None = None):
    queryset = base_queryset_for_user(user)
    if filter_name == "unread":
        queryset = queryset.filter(read_at__isnull=True)
    elif filter_name == "read":
        queryset = queryset.filter(read_at__isnull=False)
    if category and category in Notification.Category.values:
        queryset = queryset.filter(
            Q(announcement__category=category) | Q(announcement__isnull=True, category=category)
        )
    return queryset


def unread_count_for_user(user) -> int:
    return Notification.objects.filter(user=user, read_at__isnull=True).count()


def _publish_read_event(user_id: int, notification_id: int) -> None:
    if not stream_events.hub.has_subscribers(user_id):
        return
    notification = base_queryset_for_user_id(user_id).filter(pk=notification_id).first()
    if notification is None:
        return
    stream_events.hub.publish_event(
        user_id,
        "notification.read",
        {
            "notification_id": notification.pk,
            "notification": notification_payload(notification),
            "unread_count": unread_count_for_user_id(user_id),
        },
    )


def _publish_count_event(user_id: int, updated: int) -> None:
    if not stream_events.hub.has_subscribers(user_id):
        return
    stream_events.hub.publish_event(
        user_id,
        "notification.count_updated",
        {"unread_count": unread_count_for_user_id(user_id), "updated": updated},
    )


def mark_notification_read(*, user, notification_id: int) -> Notification:
    from common.exceptions import ApiError

    changed = False
    with transaction.atomic():
        notification = (
            Notification.objects.select_for_update()
            .select_related("event", "announcement", "announcement__author", "announcement__event")
            .filter(pk=notification_id, user=user)
            .first()
        )
        if notification is None:
            raise ApiError("NOT_FOUND", "Notification not found.", 404)
        if notification.read_at is None:
            notification.read_at = timezone.now()
            notification.save(update_fields=["read_at"])
            changed = True
    if changed:
        user_id = user.pk
        notification_pk = notification.pk
        transaction.on_commit(lambda: _publish_read_event(user_id, notification_pk))
    return notification


def mark_all_read(*, user) -> int:
    now = timezone.now()
    with transaction.atomic():
        updated = Notification.objects.filter(user=user, read_at__isnull=True).update(read_at=now)
    user_id = user.pk
    transaction.on_commit(lambda: _publish_count_event(user_id, updated))
    return updated


def deliver_announcement(announcement, users=None) -> int:
    """Create one delivery/read-state row per recipient for shared content."""
    from apps.announcements.services import target_users_for_announcement

    if announcement.status != "PUBLISHED":
        return 0
    targets = list((users if users is not None else target_users_for_announcement(announcement)).distinct().values_list("pk", flat=True))
    if not targets:
        return 0
    existing = set(
        Notification.objects.filter(announcement=announcement).values_list("user_id", flat=True)
    )
    rows = [
        Notification(
            user_id=user_id,
            event_id=announcement.event_id,
            announcement=announcement,
            kind=announcement.category,
            category=announcement.category,
            title="",
            message="",
            data={},
        )
        for user_id in targets
        if user_id not in existing
    ]
    if rows:
        Notification.objects.bulk_create(rows, ignore_conflicts=True)
        created_map = list(
            Notification.objects.filter(
                announcement=announcement,
                user_id__in=[user_id for user_id in targets if user_id not in existing],
            ).values_list("user_id", "pk")
        )
        schedule_created_dispatch(created_map)
    return len(rows)


def create_group_notification(
    *,
    event,
    category: str,
    title: str,
    message: str,
    target_type: str = "COMPETITORS",
    audience: str = "COMPETITORS",
    action_url: str = "",
    dedupe_key: str,
    target_university=None,
    target_users=None,
    author=None,
):
    """Create one shared content record and deliver it to the target recipients."""
    from apps.announcements.models import Announcement

    existing = Announcement.objects.filter(dedupe_key=dedupe_key).first()
    if existing is not None:
        return existing
    with transaction.atomic():
        announcement = Announcement.objects.create(
            event=event,
            title=title[:180],
            body=message,
            category=category if category in Announcement.Category.values else Announcement.Category.ANNOUNCEMENT,
            audience=audience if audience in Announcement.Audience.values else Announcement.Audience.PUBLIC,
            target_type=target_type if target_type in Announcement.TargetType.values else Announcement.TargetType.COMPETITORS,
            target_university=target_university,
            action_url=action_url,
            source=Announcement.Source.SYSTEM,
            dedupe_key=dedupe_key,
            status=Announcement.Status.PUBLISHED,
            author=author,
            published_at=timezone.now(),
        )
        if target_users is not None:
            announcement.target_users.set(target_users)
        deliver_announcement(announcement)
    return announcement


def preference_for_user(user) -> NotificationPreference:
    preference, _ = NotificationPreference.objects.get_or_create(user=user)
    return preference


def preference_payload(preference: NotificationPreference) -> dict:
    disabled = [value for value in (preference.disabled_categories or []) if value in OPTIONAL_CATEGORIES]
    tone = preference.sound_tone if preference.sound_tone in NotificationPreference.SoundTone.values else NotificationPreference.DEFAULT_SOUND_TONE
    return {
        "sound_enabled": preference.sound_enabled,
        "sound_tone": tone,
        "default_sound_tone": NotificationPreference.DEFAULT_SOUND_TONE,
        "available_sound_tones": [
            {"value": value, "label": label} for value, label in NotificationPreference.SoundTone.choices
        ],
        "in_app_enabled": preference.in_app_enabled,
        "disabled_categories": disabled,
        "optional_categories": sorted(OPTIONAL_CATEGORIES),
        "essential_categories": sorted(ESSENTIAL_CATEGORIES),
        "updated_at": preference.updated_at.isoformat(),
    }


def update_preferences(user, data: dict) -> NotificationPreference:
    from common.exceptions import ApiError

    preference = preference_for_user(user)
    errors = {}
    if "sound_enabled" in data:
        preference.sound_enabled = bool(data["sound_enabled"])
    if "sound_tone" in data:
        tone = data["sound_tone"]
        if not isinstance(tone, str) or tone not in NotificationPreference.SoundTone.values:
            errors["sound_tone"] = ["Choose a valid notification tone."]
        else:
            preference.sound_tone = tone
    if "in_app_enabled" in data:
        preference.in_app_enabled = bool(data["in_app_enabled"])
    if "disabled_categories" in data:
        raw = data["disabled_categories"]
        if not isinstance(raw, list):
            errors["disabled_categories"] = ["Provide a list of categories."]
        else:
            values = {str(value).upper() for value in raw}
            essential_requested = values & ESSENTIAL_CATEGORIES
            if essential_requested:
                errors["disabled_categories"] = [
                    "Security, account and competition notices are required and cannot be disabled."
                ]
            unknown = values - OPTIONAL_CATEGORIES - ESSENTIAL_CATEGORIES
            if unknown:
                errors["disabled_categories"] = ["Unknown notification category."]
            if not errors:
                preference.disabled_categories = sorted(values)
    if errors:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": errors})
    preference.save()
    return preference


@transaction.atomic
def process_scheduled_notifications(now=None) -> None:
    """Deliver time-based notifications exactly once using the configured schedule.

    This function is called by the management command and scheduled workers, never
    by HTTP notification GET requests.
    """
    from datetime import timedelta

    now = now or timezone.now()
    try:
        from apps.announcements import services as announcement_services

        with transaction.atomic():
            announcement_services.publish_due_announcements(now=now)
    except Exception:
        logger.exception("Scheduled announcement publication failed")

    from apps.challenges.models import Challenge
    from apps.events.models import Event
    locked = list(
        Challenge.objects.select_for_update()
        .select_related("event")
        .filter(locked_at__isnull=True, lock_at__lte=now, state=Challenge.State.PUBLISHED)
    )
    by_event: dict[int, list[Challenge]] = {}
    for challenge in locked:
        challenge.locked_at = now
        challenge.save(update_fields=["locked_at", "updated_at"])
        by_event.setdefault(challenge.event_id, []).append(challenge)
    for event_id, challenges in by_event.items():
        event = challenges[0].event
        titles = ", ".join(item.title for item in challenges[:6])
        suffix = f" and {len(challenges) - 6} more" if len(challenges) > 6 else ""
        digest = hashlib.sha1(",".join(str(item.pk) for item in sorted(challenges, key=lambda c: c.pk)).encode()).hexdigest()[:16]
        create_group_notification(
            event=event,
            category=Notification.Category.CHALLENGES,
            title="Challenges Locked",
            message=(
                f"{len(challenges)} scheduled challenge{'s' if len(challenges) != 1 else ''} "
                f"now locked: {titles}{suffix}. They are no longer available for submission."
            ),
            target_type="COMPETITORS",
            audience="COMPETITORS",
            action_url="/challenges",
            dedupe_key=f"challenge-locked:{event.pk}:{digest}",
        )

    active_events = Event.objects.filter(
        state__in=[Event.State.ACTIVE, Event.State.FROZEN], ends_at__isnull=False
    )
    for event in active_events:
        if event.ends_at <= now:
            create_group_notification(
                event=event,
                category=Notification.Category.COMPETITION,
                title="Competition Ended",
                message=(
                    f"{event.name} has reached its scheduled end time. "
                    "Review the leaderboard for results and updates."
                ),
                target_type="ALL",
                audience="PUBLIC",
                action_url="/leaderboard",
                dedupe_key=f"event-ended:{event.pk}",
            )
            continue
        window_end = now + timedelta(seconds=REMINDER_WINDOW_SECONDS)
        if event.ends_at <= window_end:
            local_end = timezone.localtime(event.ends_at)
            create_group_notification(
                event=event,
                category=Notification.Category.COMPETITION,
                title="Competition Ending Soon",
                message=(
                    f"{event.name} is approaching its scheduled conclusion on "
                    f"{local_end.strftime('%d %b %Y, %H:%M %Z')}. "
                    "Complete your remaining challenges and submit your flags before the deadline."
                ),
                target_type="ALL",
                audience="PUBLIC",
                action_url="/challenges",
                dedupe_key=f"event-ending-soon:{event.pk}:{event.ends_at.isoformat()}",
            )
