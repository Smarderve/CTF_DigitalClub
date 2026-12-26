"""Event announcements with audience filtering, revisions and notifications."""

from django.db import transaction
from django.utils import timezone

from apps.accounts.models import User
from apps.accounts.roles import PermissionCode
from apps.announcements.models import Announcement, AnnouncementRevision
from apps.audit import services as audit
from apps.events.models import Event
from apps.notifications import services as notifications
from apps.registrations.models import Registration, RegistrationStatus
from common.exceptions import ApiError
from common.policy import development_mode


def _require_permission(actor, code: str) -> None:
    if actor is None or not getattr(actor, "is_authenticated", False):
        raise ApiError("NOT_AUTHENTICATED", "Authentication is required.", 401)
    if not actor.is_active or actor.account_status != User.AccountStatus.ACTIVE:
        raise ApiError("ACCOUNT_INACTIVE", "This account is not active.", 403)
    if not actor.has_permission(code):
        raise ApiError("FORBIDDEN", "You do not have permission to perform this action.", 403)
    if not actor.has_confirmed_mfa and not development_mode():
        raise ApiError("MFA_REQUIRED", "Multi-factor authentication is required for administrative access.", 403)


def announcement_payload(item: Announcement, *, admin: bool = False) -> dict:
    payload = {
        "id": item.pk,
        "event": {"id": item.event_id, "name": item.event.name, "slug": item.event.slug},
        "title": item.title,
        "body": item.body,
        "audience": item.audience,
        "published_at": item.published_at.isoformat() if item.published_at else None,
    }
    if admin:
        payload.update(
            {
                "status": item.status,
                "author_id": item.author_id,
                "created_at": item.created_at.isoformat(),
                "updated_at": item.updated_at.isoformat(),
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
    audience = data.get("audience", instance.audience if instance else Announcement.Audience.PUBLIC)
    if not title:
        errors.setdefault("title", []).append("Enter a title.")
    if not body:
        errors.setdefault("body", []).append("Enter announcement text.")
    if audience not in Announcement.Audience.values:
        errors.setdefault("audience", []).append("Unknown audience.")
    return title, body, audience, errors


@transaction.atomic
def create_announcement(actor, data: dict, *, request=None) -> Announcement:
    _require_permission(actor, PermissionCode.ANNOUNCEMENT_PUBLISH)
    event = Event.objects.filter(pk=data.get("event_id")).first()
    title, body, audience, errors = _validate(data)
    if event is None:
        errors.setdefault("event_id", []).append("Unknown event.")
    if errors:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": errors})
    item = Announcement.objects.create(event=event, title=title[:180], body=body, audience=audience, author=actor)
    audit.record(
        actor=actor,
        action_code="announcement.created",
        target_type="announcement",
        target_id=item.pk,
        event_id=event.pk,
        request=request,
        after={"title": item.title, "audience": item.audience, "status": item.status},
    )
    return item


@transaction.atomic
def update_announcement(actor, announcement_id: int, data: dict, *, request=None) -> Announcement:
    _require_permission(actor, PermissionCode.ANNOUNCEMENT_PUBLISH)
    item = Announcement.objects.select_for_update().select_related("event").filter(pk=announcement_id).first()
    if item is None:
        raise ApiError("NOT_FOUND", "Announcement not found.", 404)
    title, body, audience, errors = _validate(data, partial=True, instance=item)
    if errors:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": errors})
    if (title != item.title or body != item.body or audience != item.audience):
        AnnouncementRevision.objects.create(
            announcement=item, title=item.title, body=item.body, audience=item.audience, editor=actor
        )
    before = {"title": item.title, "audience": item.audience}
    item.title, item.body, item.audience = title[:180], body, audience
    item.save()
    audit.record(
        actor=actor,
        action_code="announcement.updated",
        target_type="announcement",
        target_id=item.pk,
        event_id=item.event_id,
        request=request,
        before=before,
        after={"title": item.title, "audience": item.audience},
    )
    return item


def _target_users(item: Announcement):
    base = User.objects.filter(is_active=True, account_status=User.AccountStatus.ACTIVE)
    if item.audience == Announcement.Audience.COMPETITORS:
        return base.filter(pk__in=Registration.objects.filter(event=item.event, status=RegistrationStatus.APPROVED, audience="COMPETITOR").values("user_id"))
    if item.audience == Announcement.Audience.GUESTS:
        return base.filter(pk__in=Registration.objects.filter(event=item.event, status=RegistrationStatus.APPROVED, audience="GUEST").values("user_id"))
    if item.audience == Announcement.Audience.ADMINISTRATORS:
        from apps.accounts.models import RoleAssignment, PermissionGrant

        return base.filter(
            pk__in=list(RoleAssignment.objects.filter(revoked_at__isnull=True).values_list("user_id", flat=True))
            + list(PermissionGrant.objects.filter(revoked_at__isnull=True).values_list("user_id", flat=True))
            + list(User.objects.filter(account_category=User.AccountCategory.ADMINISTRATOR).values_list("pk", flat=True))
        ).distinct()
    return base.filter(
        pk__in=Registration.objects.filter(event=item.event, status=RegistrationStatus.APPROVED).values("user_id")
    )


@transaction.atomic
def publish_announcement(actor, announcement_id: int, *, request=None) -> Announcement:
    _require_permission(actor, PermissionCode.ANNOUNCEMENT_PUBLISH)
    item = Announcement.objects.select_for_update().select_related("event").filter(pk=announcement_id).first()
    if item is None:
        raise ApiError("NOT_FOUND", "Announcement not found.", 404)
    if item.status == Announcement.Status.PUBLISHED:
        return item
    if not (item.title or "").strip() or not (item.body or "").strip():
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"body": ["Announcement text is required."]}})
    item.status = Announcement.Status.PUBLISHED
    item.published_at = timezone.now()
    item.save(update_fields=["status", "published_at", "updated_at"])
    for target in _target_users(item).distinct():
        notifications.notify(
            user=target,
            event=item.event,
            kind="ANNOUNCEMENT",
            title=item.title,
            message=item.body[:2000],
            data={"announcement_id": item.pk, "event_slug": item.event.slug, "audience": item.audience},
        )
    audit.record(
        actor=actor,
        action_code="announcement.published",
        target_type="announcement",
        target_id=item.pk,
        event_id=item.event_id,
        request=request,
        after={"title": item.title, "audience": item.audience, "status": item.status},
    )
    return item


def visible_announcements(event, user=None):
    qs = Announcement.objects.filter(event=event, status=Announcement.Status.PUBLISHED).select_related("event")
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
            return qs.filter(audience=Announcement.Audience.PUBLIC)
        role = (
            Announcement.Audience.COMPETITORS
            if registration.audience == Registration.Audience.COMPETITOR
            else Announcement.Audience.GUESTS
        )
        return qs.filter(audience__in=[Announcement.Audience.PUBLIC, role])
    return qs.filter(audience=Announcement.Audience.PUBLIC)
