"""Announcements and shared notification content with audience targeting."""

from urllib.parse import urlparse

from django.db import transaction
from django.db.models import Count, Q
from django.utils import timezone

from apps.accounts.models import User
from apps.accounts.roles import PermissionCode
from apps.announcements.models import Announcement, AnnouncementRevision
from apps.audit import services as audit
from apps.events.models import Event
from apps.registrations.models import Registration, RegistrationStatus
from common.exceptions import ApiError
from common.policy import development_mode

TARGET_AUDIENCE = {
    Announcement.TargetType.COMPETITORS: Announcement.Audience.COMPETITORS,
    Announcement.TargetType.GUESTS: Announcement.Audience.GUESTS,
    Announcement.TargetType.ADMINISTRATORS: Announcement.Audience.ADMINISTRATORS,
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


def _safe_action_url(value: str) -> str:
    value = (value or "").strip()[:300]
    if not value:
        return ""
    if value.startswith("/") and not value.startswith("//"):
        return value
    parsed = urlparse(value)
    if parsed.scheme in ("http", "https") and parsed.netloc:
        return value
    raise ApiError(
        "VALIDATION_ERROR",
        "Some fields are invalid.",
        400,
        {"fields": {"action_url": ["Enter an internal path or an http(s) URL."]}},
    )


def announcement_payload(item: Announcement, *, admin: bool = False) -> dict:
    deliveries = list(item.deliveries.all())
    intended = len(deliveries)
    read_count = sum(1 for delivery in deliveries if delivery.read_at is not None)
    payload = {
        "id": item.pk,
        "event": {"id": item.event_id, "name": item.event.name, "slug": item.event.slug},
        "title": item.title,
        "body": item.body,
        "category": item.category,
        "audience": item.audience,
        "target_type": item.target_type,
        "target_university": (
            {"id": item.target_university_id, "name": item.target_university.name, "short_name": item.target_university.short_name}
            if item.target_university_id and item.target_university
            else None
        ),
        "action_url": item.action_url,
        "source": item.source,
        "priority": item.priority,
        "scheduled_for": item.scheduled_for.isoformat() if item.scheduled_for else None,
        "published_at": item.published_at.isoformat() if item.published_at else None,
    }
    if admin:
        target_users = list(item.target_users.all()) if item.target_type == Announcement.TargetType.INDIVIDUALS else []
        payload.update(
            {
                "status": item.status,
                "author_id": item.author_id,
                "sender": (
                    {
                        "id": item.author_id,
                        "name": item.author.full_name or item.author.username if item.author else "",
                        "username": item.author.username if item.author else "",
                    }
                    if item.author_id and item.author
                    else None
                ),
                "target_users": [
                    {"id": user.pk, "username": user.username, "full_name": user.full_name}
                    for user in target_users
                ],
                "created_at": item.created_at.isoformat(),
                "updated_at": item.updated_at.isoformat(),
                "stats": {
                    "intended_recipients": intended,
                    "delivered": intended,
                    "read_count": read_count,
                    "unread_count": max(0, intended - read_count),
                    "read_percentage": round((read_count / intended) * 100, 1) if intended else 0,
                },
                "revisions": [
                    {
                        "title": revision.title,
                        "body": revision.body,
                        "audience": revision.audience,
                        "editor_id": revision.editor_id,
                        "edited_at": revision.edited_at.isoformat(),
                    }
                    for revision in item.revisions.all()
                ],
            }
        )
    return payload


def _validate(data, *, partial=False, instance=None):
    errors = {}
    title = " ".join((data.get("title", instance.title if instance else "") or "").split())
    body = (data.get("body", instance.body if instance else "") or "").strip()
    audience = data.get("audience", instance.audience if instance else None)
    target_type = data.get("target_type", instance.target_type if instance else Announcement.TargetType.ALL)
    if not title:
        errors.setdefault("title", []).append("Enter a title.")
    if not body:
        errors.setdefault("body", []).append("Enter announcement text.")
    if target_type not in Announcement.TargetType.values:
        errors.setdefault("target_type", []).append("Unknown recipient group.")
    if audience is None:
        audience = TARGET_AUDIENCE.get(target_type, Announcement.Audience.PUBLIC)
    if audience not in Announcement.Audience.values:
        errors.setdefault("audience", []).append("Unknown audience.")

    category = data.get("category", instance.category if instance else Announcement.Category.ANNOUNCEMENT)
    if category not in Announcement.Category.values:
        errors.setdefault("category", []).append("Unknown notification category.")

    priority = data.get("priority", instance.priority if instance else Announcement.Priority.NORMAL)
    if priority not in Announcement.Priority.values:
        errors.setdefault("priority", []).append("Unknown announcement priority.")

    scheduled_for = instance.scheduled_for if instance else None
    raw_scheduled = data.get("scheduled_for")
    if "scheduled_for" in data:
        if raw_scheduled in (None, ""):
            scheduled_for = None
        else:
            from datetime import datetime
            try:
                parsed = datetime.fromisoformat(str(raw_scheduled).replace("Z", "+00:00"))
                if timezone.is_naive(parsed):
                    parsed = timezone.make_aware(parsed, timezone.get_current_timezone())
                if parsed <= timezone.now():
                    errors.setdefault("scheduled_for", []).append("Scheduled publication time must be in the future.")
                else:
                    scheduled_for = parsed
            except (TypeError, ValueError):
                errors.setdefault("scheduled_for", []).append("Enter a valid schedule timestamp.")

    action_url = instance.action_url if instance else ""
    if "action_url" in data:
        try:
            action_url = _safe_action_url(data.get("action_url") or "")
        except ApiError as exc:
            errors.update(exc.details.get("fields", {}) if getattr(exc, "details", None) else {"action_url": [exc.message]})
    elif "destination_url" in data:
        try:
            action_url = _safe_action_url(data.get("destination_url") or "")
        except ApiError as exc:
            errors.update(exc.details.get("fields", {}) if getattr(exc, "details", None) else {"action_url": [exc.message]})

    university = instance.target_university if instance else None
    university_id = data.get("target_university_id", data.get("university_id", data.get("target_university")))
    if university_id in ("", None):
        if "target_university_id" in data or "university_id" in data or "target_university" in data:
            university = None
        if target_type == Announcement.TargetType.UNIVERSITY:
            errors.setdefault("target_university_id", []).append("Choose a university for this announcement.")
    else:
        from apps.universities.models import University

        university = University.objects.filter(pk=university_id).first() if str(university_id).isdigit() else None
        if university is None:
            errors.setdefault("target_university_id", []).append("Unknown university.")
    if target_type != Announcement.TargetType.UNIVERSITY:
        university = None

    raw_user_ids = data.get(
        "target_user_ids",
        data.get("recipient_ids", data.get("target_users", None)),
    )
    user_ids = None
    if raw_user_ids is not None:
        if not isinstance(raw_user_ids, (list, tuple)):
            errors.setdefault("target_user_ids", []).append("Provide a list of participant ids.")
            raw_user_ids = []
        user_ids = []
        for value in raw_user_ids:
            try:
                user_ids.append(int(value))
            except (TypeError, ValueError):
                errors.setdefault("target_user_ids", []).append("Participant ids must be numbers.")
                break
        user_ids = sorted(set(user_ids))
    elif target_type == Announcement.TargetType.INDIVIDUALS and (instance is None or not partial):
        errors.setdefault("target_user_ids", []).append("Choose at least one participant.")
    if target_type == Announcement.TargetType.INDIVIDUALS and user_ids is not None and not user_ids:
        errors.setdefault("target_user_ids", []).append("Choose at least one participant.")

    return title, body, audience, category, target_type, university, user_ids, action_url, priority, scheduled_for, errors


def _resolve_target_queryset(event, *, audience, target_type, university=None, user_ids=None):
    from apps.accounts.models import PermissionGrant, RoleAssignment

    base = User.objects.filter(is_active=True, account_status=User.AccountStatus.ACTIVE)
    approved = Registration.objects.filter(event=event, status=RegistrationStatus.APPROVED)
    if target_type == Announcement.TargetType.ADMINISTRATORS or audience == Announcement.Audience.ADMINISTRATORS:
        admin_ids = (
            list(RoleAssignment.objects.filter(revoked_at__isnull=True).values_list("user_id", flat=True))
            + list(PermissionGrant.objects.filter(revoked_at__isnull=True).values_list("user_id", flat=True))
            + list(User.objects.filter(account_category=User.AccountCategory.ADMINISTRATOR).values_list("pk", flat=True))
        )
        return base.filter(pk__in=admin_ids).distinct()
    if target_type == Announcement.TargetType.INDIVIDUALS:
        return base.filter(pk__in=user_ids or [])
    if target_type == Announcement.TargetType.UNIVERSITY:
        return base.filter(pk__in=approved.filter(university=university).values("user_id")).distinct()
    if target_type == Announcement.TargetType.COMPETITORS or audience == Announcement.Audience.COMPETITORS:
        return base.filter(
            pk__in=approved.filter(audience=Registration.Audience.COMPETITOR).values("user_id")
        ).distinct()
    if target_type == Announcement.TargetType.GUESTS or audience == Announcement.Audience.GUESTS:
        return base.filter(pk__in=approved.filter(audience=Registration.Audience.GUEST).values("user_id")).distinct()
    return base.filter(pk__in=approved.values("user_id")).distinct()


def target_users_for_announcement(item: Announcement):
    return _resolve_target_queryset(
        item.event,
        audience=item.audience,
        target_type=item.target_type,
        university=item.target_university if item.target_university_id else None,
        user_ids=list(item.target_users.values_list("pk", flat=True)) if item.target_type == Announcement.TargetType.INDIVIDUALS else None,
    )


@transaction.atomic
def create_announcement(actor, data: dict, *, request=None) -> Announcement:
    _require_permission(actor, PermissionCode.ANNOUNCEMENT_PUBLISH)
    event = Event.objects.filter(pk=data.get("event_id")).first()
    title, body, audience, category, target_type, university, user_ids, action_url, priority, scheduled_for, errors = _validate(data)
    if event is None:
        errors.setdefault("event_id", []).append("Unknown event.")
    if errors:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": errors})
    if target_type == Announcement.TargetType.INDIVIDUALS:
        from apps.accounts.models import User as Account

        found = set(Account.objects.filter(pk__in=user_ids).values_list("pk", flat=True))
        missing = sorted(set(user_ids) - found)
        if missing:
            raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"target_user_ids": ["One or more participants were not found."]}})
    item = Announcement.objects.create(
        event=event,
        title=title[:180],
        body=body,
        audience=audience,
        category=category,
        target_type=target_type,
        target_university=university,
        action_url=action_url,
        author=actor,
        priority=priority,
        scheduled_for=scheduled_for,
    )
    if target_type == Announcement.TargetType.INDIVIDUALS:
        item.target_users.set(user_ids or [])
    audit.record(
        actor=actor,
        action_code="announcement.created",
        target_type="announcement",
        target_id=item.pk,
        event_id=event.pk,
        request=request,
        after={
            "title": item.title,
            "audience": item.audience,
            "category": item.category,
            "target_type": item.target_type,
            "status": item.status,
        },
    )
    return item


@transaction.atomic
def update_announcement(actor, announcement_id: int, data: dict, *, request=None) -> Announcement:
    _require_permission(actor, PermissionCode.ANNOUNCEMENT_PUBLISH)
    item = Announcement.objects.select_for_update().select_related("event", "target_university").filter(pk=announcement_id).first()
    if item is None:
        raise ApiError("NOT_FOUND", "Announcement not found.", 404)
    if item.source != Announcement.Source.ADMIN:
        raise ApiError("FORBIDDEN", "Automatic platform notifications cannot be edited.", 403)
    title, body, audience, category, target_type, university, user_ids, action_url, priority, scheduled_for, errors = _validate(data, partial=True, instance=item)
    if errors:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": errors})
    changed_content = (
        title != item.title or body != item.body or audience != item.audience or category != item.category
    )
    if changed_content:
        AnnouncementRevision.objects.create(
            announcement=item, title=item.title, body=item.body, audience=item.audience, editor=actor
        )
    before = {
        "title": item.title,
        "audience": item.audience,
        "category": item.category,
        "target_type": item.target_type,
    }
    item.title, item.body, item.audience = title[:180], body, audience
    item.category = category
    item.target_type = target_type
    item.target_university = university
    item.action_url = action_url
    item.priority = priority
    item.scheduled_for = scheduled_for
    item.save()
    if user_ids is not None:
        item.target_users.set(user_ids if target_type == Announcement.TargetType.INDIVIDUALS else [])
    elif target_type != Announcement.TargetType.INDIVIDUALS:
        item.target_users.clear()
    audit.record(
        actor=actor,
        action_code="announcement.updated",
        target_type="announcement",
        target_id=item.pk,
        event_id=item.event_id,
        request=request,
        before=before,
        after={
            "title": item.title,
            "audience": item.audience,
            "category": item.category,
            "target_type": item.target_type,
        },
    )
    return item


@transaction.atomic
def publish_announcement(actor, announcement_id: int, *, request=None) -> Announcement:
    _require_permission(actor, PermissionCode.ANNOUNCEMENT_PUBLISH)
    item = Announcement.objects.select_for_update().select_related("event").filter(pk=announcement_id).first()
    if item is None:
        raise ApiError("NOT_FOUND", "Announcement not found.", 404)
    if item.source != Announcement.Source.ADMIN:
        raise ApiError("FORBIDDEN", "Automatic platform notifications cannot be published here.", 403)
    if item.status == Announcement.Status.PUBLISHED:
        from apps.notifications.services import deliver_announcement

        deliver_announcement(item)
        return item
    if not (item.title or "").strip() or not (item.body or "").strip():
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"body": ["Announcement text is required."]}})
    if item.target_type == Announcement.TargetType.INDIVIDUALS and not item.target_users.exists():
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"target_user_ids": ["Choose at least one participant."]}})
    item.status = Announcement.Status.PUBLISHED
    item.published_at = timezone.now()
    item.scheduled_for = None
    item.save(update_fields=["status", "published_at", "scheduled_for", "updated_at"])
    from apps.notifications.services import deliver_announcement

    delivered = deliver_announcement(item)
    audit.record(
        actor=actor,
        action_code="announcement.published",
        target_type="announcement",
        target_id=item.pk,
        event_id=item.event_id,
        request=request,
        after={
            "title": item.title,
            "audience": item.audience,
            "category": item.category,
            "target_type": item.target_type,
            "status": item.status,
            "delivered": delivered,
        },
    )
    return item


def preview_announcement(actor, data: dict) -> dict:
    _require_permission(actor, PermissionCode.ANNOUNCEMENT_PUBLISH)
    event = Event.objects.filter(pk=data.get("event_id")).first()
    title, body, audience, category, target_type, university, user_ids, action_url, priority, scheduled_for, errors = _validate(data)
    if event is None:
        errors.setdefault("event_id", []).append("Unknown event.")
    if errors:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": errors})
    users = _resolve_target_queryset(
        event,
        audience=audience,
        target_type=target_type,
        university=university,
        user_ids=user_ids,
    )
    recipients = list(users.order_by("username")[:50])
    return {
        "title": title[:180],
        "message": body,
        "category": category,
        "target_type": target_type,
        "audience": audience,
        "action_url": action_url,
        "event": {"id": event.pk, "name": event.name, "slug": event.slug},
        "target_count": users.count(),
        "sample_recipients": [
            {"id": user.pk, "username": user.username, "full_name": user.full_name} for user in recipients
        ],
    }


def visible_announcements(event, user=None):
    qs = (
        Announcement.objects.filter(
            event=event,
            status=Announcement.Status.PUBLISHED,
            source=Announcement.Source.ADMIN,
        )
        .select_related("event", "author", "target_university")
        .prefetch_related("target_users")
    )
    if user is not None and user.is_authenticated:
        if user.is_administrator:
            return qs
        registration = (
            Registration.objects.filter(
                event=event,
                user=user,
                status=RegistrationStatus.APPROVED,
                user__account_status=User.AccountStatus.ACTIVE,
            )
            .order_by("-submitted_at", "-id")
            .first()
        )
        if registration is None:
            return qs.filter(audience=Announcement.Audience.PUBLIC, target_type=Announcement.TargetType.ALL)
        role = (
            Announcement.Audience.COMPETITORS
            if registration.audience == Registration.Audience.COMPETITOR
            else Announcement.Audience.GUESTS
        )
        conditions = Q(
            target_type=Announcement.TargetType.ALL,
            audience__in=[Announcement.Audience.PUBLIC, role],
        )
        conditions |= Q(target_type=Announcement.TargetType.UNIVERSITY, target_university_id=registration.university_id)
        conditions |= Q(target_type=role)
        conditions |= Q(target_type=Announcement.TargetType.INDIVIDUALS, target_users=user)
        return qs.filter(conditions).distinct()
    return qs.filter(audience=Announcement.Audience.PUBLIC, target_type=Announcement.TargetType.ALL)


def publish_due_announcements(now=None) -> int:
    """Publish admin announcements whose scheduled time has arrived."""
    now = now or timezone.now()
    due = (
        Announcement.objects.select_for_update(skip_locked=True)
        .filter(
            source=Announcement.Source.ADMIN,
            status=Announcement.Status.DRAFT,
            scheduled_for__isnull=False,
            scheduled_for__lte=now,
        )
        .order_by("scheduled_for", "id")
    )
    published = 0
    for item in due:
        if not (item.title or "").strip() or not (item.body or "").strip():
            continue
        item.status = Announcement.Status.PUBLISHED
        item.published_at = now
        item.scheduled_for = None
        item.save(update_fields=["status", "published_at", "scheduled_for", "updated_at"])
        from apps.notifications.services import deliver_announcement

        delivered = deliver_announcement(item)
        audit.record(
            actor=None,
            action_code="announcement.published",
            target_type="announcement",
            target_id=item.pk,
            event_id=item.event_id,
            reason="Scheduled announcement publication",
            after={"title": item.title, "status": item.status, "delivered": delivered, "scheduled": True},
        )
        published += 1
    return published


def admin_analytics() -> dict:
    base = Announcement.objects.filter(source=Announcement.Source.ADMIN, status=Announcement.Status.PUBLISHED)
    from apps.notifications.models import Notification

    deliveries = Notification.objects.filter(announcement__source=Announcement.Source.ADMIN, announcement__status=Announcement.Status.PUBLISHED)
    total_recipients = deliveries.count()
    read_count = deliveries.filter(read_at__isnull=False).count()
    return {
        "total_published": base.count(),
        "total_recipients": total_recipients,
        "total_read": read_count,
        "total_unread": max(0, total_recipients - read_count),
        "read_percentage": round((read_count / total_recipients) * 100, 1) if total_recipients else 0,
    }
