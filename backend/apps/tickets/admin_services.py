"""Administrative check-in history and reversal services."""

from datetime import date

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.accounts.roles import PermissionCode
from apps.audit import services as audit
from apps.audit.models import AuditLog
from apps.tickets.models import CheckIn, Ticket
from apps.tickets.services import _require_permission, staff_ticket_payload, ticket_reference
from common.exceptions import ApiError


def checkin_payload(checkin: CheckIn, *, include_qr: bool = False) -> dict:
    ticket = checkin.ticket
    payload = staff_ticket_payload(ticket, include_qr=include_qr)
    return {
        "id": checkin.pk,
        "ticket_id": ticket.pk,
        "ticket_reference": ticket_reference(ticket),
        "full_name": payload["full_name"],
        "username": payload["username"],
        "email": payload["email"],
        "phone_number": payload["phone_number"],
        "avatar_url": payload["avatar_url"],
        "avatar_variant": payload.get("avatar_variant"),
        "university": payload["university"],
        "university_name": payload["university_name"],
        "audience": payload["audience"],
        "participation_category": payload["participation_category"],
        "participant_type": payload["participant_type"],
        "ticket_status": payload["ticket_status"],
        "check_in_status": payload["check_in_status"],
        "issued_at": payload["issued_at"],
        "checked_in_at": payload["checked_in_at"],
        "qr_svg": payload.get("qr_svg") if include_qr else None,
        "registration_id": checkin.registration_id,
        "method": checkin.method,
        "operator_id": checkin.operator_id,
        "operator_name": (
            (checkin.operator.full_name or checkin.operator.username)
            if checkin.operator_id and checkin.operator
            else "System"
        ),
        "operator_username": checkin.operator.username if checkin.operator_id and checkin.operator else "",
        "checked_in_at": checkin.checked_in_at.isoformat(),
        "notes": checkin.notes,
        "reversed_at": checkin.reversed_at.isoformat() if checkin.reversed_at else None,
        "reversed_by_name": (
            (checkin.reversed_by.full_name or checkin.reversed_by.username)
            if checkin.reversed_by_id and checkin.reversed_by
            else ""
        ),
        "reversal_reason": checkin.reversal_reason,
        "active": checkin.reversed_at is None,
    }


def admin_checkin_payload(params) -> dict:
    qs = CheckIn.objects.select_related(
        "ticket", "ticket__event", "ticket__user", "ticket__registration__university",
        "ticket__user__university", "registration", "operator", "reversed_by", "user",
    )
    event = params.get("event")
    if event:
        qs = qs.filter(event_id=event) if str(event).isdigit() else qs.filter(event__slug=event)
    university = params.get("university")
    if university:
        qs = (
            qs.filter(registration__university_id=university)
            if str(university).isdigit()
            else qs.filter(registration__university__short_name__iexact=university)
        )
    audience = params.get("audience")
    if audience:
        qs = qs.filter(registration__audience=audience)
    method = params.get("method")
    if method:
        qs = qs.filter(method=method)
    state = params.get("state")
    if state == "active":
        qs = qs.filter(reversed_at__isnull=True)
    elif state == "reversed":
        qs = qs.filter(reversed_at__isnull=False)
    query = (params.get("q") or params.get("query") or "").strip()
    if query:
        condition = (
            Q(user__full_name__icontains=query) | Q(user__username__icontains=query)
            | Q(user__email__icontains=query)
            | Q(registration__registration_number_normalized__icontains=query.upper())
            | Q(operator__username__icontains=query) | Q(operator__full_name__icontains=query)
        )
        if query.upper().startswith("TKT-") and query[4:].isdigit():
            condition |= Q(ticket_id=int(query[4:]))
        elif query.isdigit():
            condition |= Q(ticket_id=int(query)) | Q(pk=int(query))
        qs = qs.filter(condition)
    for key, lookup in (("date_from", "checked_in_at__date__gte"), ("date_to", "checked_in_at__date__lte")):
        value = params.get(key)
        if value:
            try:
                parsed = date.fromisoformat(value)
            except ValueError:
                continue
            qs = qs.filter(**{lookup: parsed})
    try:
        page_size = min(max(int(params.get("page_size", 20)), 1), 100)
        page = max(int(params.get("page", 1)), 1)
    except (TypeError, ValueError):
        page_size, page = 20, 1
    count = qs.count()
    start = (page - 1) * page_size
    items = qs.order_by("-checked_in_at", "-id")[start:start + page_size]
    totals = {
        "total": CheckIn.objects.count(),
        "active": CheckIn.objects.filter(reversed_at__isnull=True).count(),
        "reversed": CheckIn.objects.filter(reversed_at__isnull=False).count(),
        "today": CheckIn.objects.filter(
            reversed_at__isnull=True, checked_in_at__date=timezone.localdate()
        ).count(),
    }
    return {
        "results": [checkin_payload(item) for item in items],
        "count": count,
        "page": page,
        "page_size": page_size,
        "pages": max(1, (count + page_size - 1) // page_size),
        "totals": totals,
    }


def admin_ticket_stats() -> dict:
    """Ticket counts from live database records for the ticket dashboard."""
    issued = Ticket.objects.count()
    verified = Ticket.objects.filter(status=Ticket.Status.CHECKED_IN).count()
    revoked = Ticket.objects.filter(status=Ticket.Status.REVOKED).count()
    remaining = Ticket.objects.filter(status=Ticket.Status.ACTIVE).count()
    invalid_attempts = AuditLog.objects.filter(action_code="ticket.checkin_refused").count()
    return {
        "issued": issued,
        "verified": verified,
        "unverified": max(0, issued - verified),
        "remaining": remaining,
        "revoked": revoked,
        "invalid_attempts": invalid_attempts,
    }


def get_checkin_detail(actor, checkin_id: int) -> dict:
    _require_permission(actor, PermissionCode.CHECKIN_PERFORM)
    item = (
        CheckIn.objects.select_related(
            "ticket", "ticket__event", "ticket__user", "ticket__registration__university",
            "ticket__user__university", "registration", "operator", "reversed_by", "user",
        )
        .filter(pk=checkin_id)
        .first()
    )
    if item is None:
        raise ApiError("NOT_FOUND", "Check-in record not found.", 404)
    return checkin_payload(item, include_qr=True)


@transaction.atomic
def reverse_checkin(actor, checkin_id: int, *, reason: str, request=None) -> CheckIn:
    _require_permission(actor, PermissionCode.CHECKIN_PERFORM)
    reason = (reason or "").strip()
    if not reason:
        raise ApiError(
            "VALIDATION_ERROR",
            "Some fields are invalid.",
            400,
            {"fields": {"reason": ["A reason is required to reverse a check-in."]}},
        )
    checkin = (
        CheckIn.objects.select_for_update()
        .select_related("ticket", "event", "operator")
        .filter(pk=checkin_id)
        .first()
    )
    if checkin is None:
        raise ApiError("NOT_FOUND", "Check-in record not found.", 404)
    if checkin.reversed_at is not None:
        raise ApiError("ALREADY_REVERSED", "This check-in is already reversed.", 409)
    ticket = Ticket.objects.select_for_update().get(pk=checkin.ticket_id)
    if ticket.status != Ticket.Status.CHECKED_IN:
        raise ApiError("NOT_CHECKED_IN", "Only a checked-in ticket can be reversed.", 409)
    previous_checked_in_at = checkin.checked_in_at
    now = timezone.now()
    checkin.reversed_at = now
    checkin.reversed_by = actor
    checkin.reversal_reason = reason[:255]
    checkin.save(update_fields=["reversed_at", "reversed_by", "reversal_reason"])
    ticket.status = Ticket.Status.ACTIVE
    ticket.checked_in_at = None
    ticket.save(update_fields=["status", "checked_in_at"])
    audit.record(
        actor=actor,
        action_code="ticket.checkin_reversed",
        target_type="ticket",
        target_id=ticket.pk,
        event_id=ticket.event_id,
        reason=reason[:255],
        request=request,
        before={
            "status": Ticket.Status.CHECKED_IN,
            "checkin_id": checkin.pk,
            "checked_in_at": previous_checked_in_at.isoformat(),
        },
        after={"status": Ticket.Status.ACTIVE, "reversed_at": now.isoformat()},
    )
    return checkin
