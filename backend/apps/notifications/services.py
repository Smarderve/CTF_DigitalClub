"""In-app notification delivery foundation.

All notifications are persisted in the database. Email is intentionally not
claimed as working because no email provider is configured yet; a future
provider can consume the same records or be called after commit.
"""

from django.utils import timezone

from apps.notifications.models import Notification


def notify(*, user, event=None, kind: str, title: str, message: str, data: dict | None = None) -> Notification:
    return Notification.objects.create(
        user=user,
        event=event,
        kind=kind,
        title=title,
        message=message,
        data=data or {},
    )


def notification_payload(notification: Notification) -> dict:
    return {
        "id": notification.pk,
        "kind": notification.kind,
        "title": notification.title,
        "message": notification.message,
        "data": notification.data,
        "event": (
            {"id": notification.event_id, "name": notification.event.name, "slug": notification.event.slug}
            if notification.event_id and notification.event
            else None
        ),
        "read": notification.read_at is not None,
        "read_at": notification.read_at.isoformat() if notification.read_at else None,
        "created_at": notification.created_at.isoformat(),
    }


def notifications_for_user(user):
    return Notification.objects.filter(user=user).select_related("event")


def unread_count_for_user(user) -> int:
    return Notification.objects.filter(user=user, read_at__isnull=True).count()


def mark_notification_read(*, user, notification_id: int) -> Notification:
    from common.exceptions import ApiError

    notification = Notification.objects.filter(pk=notification_id, user=user).first()
    if notification is None:
        raise ApiError("NOT_FOUND", "Notification not found.", 404)
    if notification.read_at is None:
        notification.read_at = timezone.now()
        notification.save(update_fields=["read_at"])
    return notification


def mark_all_read(*, user) -> int:
    now = timezone.now()
    return Notification.objects.filter(user=user, read_at__isnull=True).update(read_at=now)
