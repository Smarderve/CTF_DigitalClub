"""Retention, anonymization, dispute holds and archival helpers (D-15)."""

from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import User
from apps.audit import services as audit
from apps.audit.models import AuditLog, RetentionHold, RetentionRun
from apps.events.models import Event
from apps.registrations.models import Registration
from apps.submissions.models import Submission
from apps.tickets.models import CheckIn, Ticket
from common.exceptions import ApiError


def _active_holds(event, category):
    return RetentionHold.objects.filter(event=event, closed_at__isnull=True, category__in=[RetentionHold.Category.ALL, category])


def _held_user_ids(event, category):
    return set(_active_holds(event, category).filter(user__isnull=False).values_list("user_id", flat=True))


def _event_hold(event, category):
    return _active_holds(event, category).filter(user__isnull=True).exists()


def _event_end(event: Event):
    return event.completed_at or event.ends_at


def _record(category, affected=0, skipped=0, details=None, actor=None):
    return RetentionRun.objects.create(
        category=category, affected_count=affected, skipped_count=skipped, details=details or {}, actor=actor
    )


def run_retention(*, now=None, actor=None, request=None) -> list[RetentionRun]:
    now = now or timezone.now()
    runs = []
    for event in Event.objects.filter(state__in=[Event.State.ACTIVE, Event.State.FROZEN, Event.State.COMPLETED, Event.State.ARCHIVED]):
        end = _event_end(event)
        if end is None:
            continue

        # Identity documents: event end + 14 days unless a dispute hold is open.
        if now >= end + timedelta(days=settings.RETENTION_DOCUMENT_DAYS):
            held_users = _held_user_ids(event, RetentionHold.Category.IDENTITY_DOCUMENTS)
            event_held = _event_hold(event, RetentionHold.Category.IDENTITY_DOCUMENTS)
            cleared = 0
            skipped = 0
            if event_held:
                skipped = Registration.objects.filter(event=event).exclude(college_id_document="").count()
            else:
                qs = Registration.objects.select_for_update().filter(event=event).exclude(college_id_document="").exclude(user_id__in=held_users)
                for reg in qs:
                    if reg.college_id_document:
                        try:
                            reg.college_id_document.delete(save=False)
                        except OSError:
                            pass
                    reg.college_id_document = ""
                    reg.college_id_original_name = ""
                    reg.college_id_content_type = ""
                    reg.college_id_size = 0
                    reg.college_id_sha256 = ""
                    reg.college_id_uploaded_at = None
                    reg.save(update_fields=["college_id_document", "college_id_original_name", "college_id_content_type", "college_id_size", "college_id_sha256", "college_id_uploaded_at", "updated_at"])
                    cleared += 1
                skipped = Registration.objects.filter(event=event, user_id__in=held_users).exclude(college_id_document="").count()
            if cleared or skipped:
                runs.append(_record("IDENTITY_DOCUMENTS", cleared, skipped, {"event_id": event.pk}, actor=actor))

        # Registration identity: event end + 1 year -> anonymize identifiers.
        if now >= end + timedelta(days=settings.RETENTION_IDENTITY_DAYS):
            held_users = _held_user_ids(event, RetentionHold.Category.REGISTRATION_IDENTITY)
            event_held = _event_hold(event, RetentionHold.Category.REGISTRATION_IDENTITY)
            regs = list(Registration.objects.filter(event=event).select_related("user"))
            affected = 0
            skipped = 0
            if event_held:
                skipped = len(regs)
            else:
                with transaction.atomic():
                    for reg in regs:
                        if reg.user_id in held_users:
                            skipped += 1
                            continue
                        user = reg.user
                        changed = False
                        if user.email != f"anonymized-{user.pk}@invalid.local":
                            user.email = f"anonymized-{user.pk}@invalid.local"
                            user.full_name = "Archived participant"
                            user.registration_number = ""
                            user.username = f"participant_{user.pk}"
                            user.public_listing_opt_out = True
                            user.is_anonymized = True
                            user.save()
                            changed = True
                        if reg.registration_number or reg.registration_number_normalized:
                            reg.registration_number = ""
                            reg.registration_number_normalized = ""
                            reg.save(update_fields=["registration_number", "registration_number_normalized", "updated_at"])
                            changed = True
                        if changed:
                            affected += 1
                if affected or skipped:
                    runs.append(_record("REGISTRATION_IDENTITY", affected, skipped, {"event_id": event.pk}, actor=actor))

        # Submission attempts: event end + 90 days.
        if now >= end + timedelta(days=settings.RETENTION_SUBMISSION_DAYS):
            held_users = _held_user_ids(event, RetentionHold.Category.SUBMISSIONS)
            event_held = _event_hold(event, RetentionHold.Category.SUBMISSIONS)
            qs = Submission.objects.filter(event=event)
            if event_held:
                skipped = qs.count()
                deleted = 0
            else:
                skipped = qs.filter(user_id__in=held_users).count()
                deleted, _ = qs.exclude(user_id__in=held_users).delete()
            if deleted or skipped:
                runs.append(_record("SUBMISSIONS", deleted, skipped, {"event_id": event.pk}, actor=actor))

        # Check-in records: event end + 90 days.
        if now >= end + timedelta(days=settings.RETENTION_CHECKIN_DAYS):
            held_users = _held_user_ids(event, RetentionHold.Category.CHECKINS)
            event_held = _event_hold(event, RetentionHold.Category.CHECKINS)
            qs = CheckIn.objects.filter(event=event)
            if event_held:
                skipped = qs.count()
                deleted = 0
            else:
                held_ticket_ids = list(qs.filter(user_id__in=held_users).values_list("ticket_id", flat=True))
                skipped = len(held_ticket_ids)
                deletable = qs.exclude(ticket_id__in=held_ticket_ids)
                ticket_ids = list(deletable.values_list("ticket_id", flat=True))
                deleted, _ = deletable.delete()
                if ticket_ids:
                    Ticket.objects.filter(pk__in=ticket_ids).update(status=Ticket.Status.REVOKED, checked_in_at=None, revoked_at=now)
            if deleted or skipped:
                runs.append(_record("CHECKINS", deleted, skipped, {"event_id": event.pk}, actor=actor))

        # Event-linked audit logs: at least 1 year after event end.
        if now >= end + timedelta(days=settings.RETENTION_AUDIT_DAYS):
            event_held = _event_hold(event, RetentionHold.Category.AUDIT_LOGS)
            qs = AuditLog.objects.filter(event_id=event.pk)
            if event_held:
                skipped = qs.count()
                deleted = 0
            else:
                skipped = 0
                deleted, _ = qs.delete()
            if deleted or skipped:
                runs.append(_record("AUDIT_LOGS", deleted, skipped, {"event_id": event.pk}, actor=actor))

    # Truncated IP/security logs are kept only 30 days.
    ip_cutoff = now - timedelta(days=settings.RETENTION_SECURITY_LOG_DAYS)
    ip_cleared = AuditLog.objects.filter(created_at__lt=ip_cutoff).exclude(ip_truncated="").update(ip_truncated="")
    if ip_cleared:
        runs.append(_record("SECURITY_IP_LOGS", ip_cleared, 0, {}, actor=actor))
    if actor is not None:
        audit.record(
            actor=actor,
            action_code="retention.run",
            target_type="retention",
            reason="Scheduled retention executed",
            request=request,
            after={"runs": len(runs)},
        )
    return runs


def open_hold(actor, *, event_id: int, category: str, user_id: int | None = None, reason: str, request=None) -> RetentionHold:
    if not (reason or "").strip():
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"reason": ["A reason is required."]}})
    event = Event.objects.filter(pk=event_id).first()
    if event is None:
        raise ApiError("NOT_FOUND", "Event not found.", 404)
    if category not in RetentionHold.Category.values:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"category": ["Unknown retention category."]}})
    hold = RetentionHold.objects.create(event=event, user_id=user_id, category=category, reason=reason[:500], opened_by=actor)
    audit.record(actor=actor, action_code="retention.hold_opened", target_type="retention_hold", target_id=hold.pk, event_id=event.pk, reason=reason, request=request, after={"category": category, "user_id": user_id})
    return hold


def close_hold(actor, hold_id: int, *, reason: str = "", request=None) -> RetentionHold:
    hold = RetentionHold.objects.select_for_update().filter(pk=hold_id, closed_at__isnull=True).first()
    if hold is None:
        raise ApiError("NOT_FOUND", "Open retention hold not found.", 404)
    hold.closed_at = timezone.now()
    hold.closed_by = actor
    hold.save(update_fields=["closed_at", "closed_by"])
    audit.record(actor=actor, action_code="retention.hold_closed", target_type="retention_hold", target_id=hold.pk, event_id=hold.event_id, reason=reason or "Dispute closed; retention resumes", request=request)
    return hold


def sanitized_event_export(event: Event) -> dict:
    """Whitelisted public educational export. Never includes flags, files, paths or identities."""
    from apps.challenges.models import Challenge

    challenges = []
    for challenge in Challenge.objects.filter(event=event, state=Challenge.State.PUBLISHED).select_related("category").prefetch_related("hints").order_by("category__order", "category__name", "order", "id"):
        challenges.append(
            {
                "title": challenge.title,
                "category": challenge.category.name,
                "category_slug": challenge.category.slug,
                "difficulty": challenge.difficulty,
                "writeup": challenge.public_writeup,
            }
        )
    return {
        "event": {"name": event.name, "slug": event.slug},
        "challenges": challenges,
        "notice": "Sanitized educational export. It excludes flags, hints, attachments, credentials and participant data.",
    }
