"""QR ticket issuing, hashed tokens, replacement, corrections and atomic check-in."""

import hashlib
import hmac
import io
import re
import secrets
import struct
import zlib

import qrcode
import qrcode.image.svg
from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import User
from apps.accounts.roles import PermissionCode, RoleName
from apps.audit import services as audit
from apps.events.models import Event
from apps.registrations.models import Registration, RegistrationStatus
from apps.tickets.models import CheckIn, Ticket, TicketCorrectionRequest
from common.exceptions import ApiError
from common.policy import (
    account_can_participate,
    development_mode,
    ensure_participant_access,
    registration_is_approved,
    registration_is_ticket_eligible,
    ticket_access_statuses,
)


def _require_permission(actor, code: str) -> None:
    if actor is None or not getattr(actor, "is_authenticated", False):
        raise ApiError("NOT_AUTHENTICATED", "Authentication is required.", 401)
    if not actor.is_active or actor.account_status != User.AccountStatus.ACTIVE:
        raise ApiError("ACCOUNT_INACTIVE", "This account is not active.", 403)
    if not actor.has_permission(code):
        raise ApiError("FORBIDDEN", "You do not have permission to perform this action.", 403)
    if not actor.has_confirmed_mfa and not development_mode():
        raise ApiError("MFA_REQUIRED", "Multi-factor authentication is required for administrative access.", 403)


def _super_admin(actor) -> bool:
    return RoleName.SUPER_ADMINISTRATOR in actor._active_role_names()


# New credentials are opaque: random nonce + server HMAC. No sequential ticket id is encoded.
TOKEN_FORMAT_RE = re.compile(r"^(?:[A-Za-z0-9_-]{16,64}\.[0-9a-f]{32}|\d+\.[A-Za-z0-9_-]{16,64}\.[0-9a-f]{32})$")


def _signed_token(ticket: Ticket) -> str:
    signature = hmac.new(
        settings.SECRET_KEY.encode(), f"{ticket.pk}:{ticket.token_nonce}".encode(), hashlib.sha256
    ).hexdigest()[:32]
    return f"{ticket.token_nonce}.{signature}"


def _legacy_token(ticket: Ticket) -> str:
    # Supports previously issued tickets whose stored hash used the older format.
    signature = hmac.new(
        settings.SECRET_KEY.encode(), f"{ticket.pk}:{ticket.token_nonce}".encode(), hashlib.sha256
    ).hexdigest()[:32]
    return f"{ticket.pk}.{ticket.token_nonce}.{signature}"


def _token_for(ticket: Ticket) -> str:
    token = _signed_token(ticket)
    if ticket.token_hash == _token_hash(token):
        return token
    legacy = _legacy_token(ticket)
    if ticket.token_hash == _token_hash(legacy):
        return legacy
    return token


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _qr_svg(token: str) -> str:
    image = qrcode.make(token, image_factory=qrcode.image.svg.SvgPathImage)
    buffer = io.BytesIO()
    image.save(buffer)
    return buffer.getvalue().decode("utf-8")


def _png_chunk(kind: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)


def qr_png_bytes(token: str, *, box_size: int = 24) -> bytes:
    """Render the opaque credential to a high-resolution grayscale PNG without Pillow."""
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, border=4)
    qr.add_data(token)
    qr.make(fit=True)
    matrix = qr.get_matrix()
    size = len(matrix) * box_size
    raw = bytearray()
    for row in matrix:
        pixels = bytearray()
        for cell in row:
            pixels.extend((b"\x00" if cell else b"\xff") * box_size)
        for _ in range(box_size):
            raw.append(0)
            raw.extend(pixels)
    header = struct.pack(">IIBBBBB", size, size, 8, 0, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", header)
        + _png_chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + _png_chunk(b"IEND", b"")
    )


def ticket_reference(ticket: Ticket) -> str:
    return f"TKT-{ticket.pk:06d}"


def _create_ticket(event, registration, user, *, issued_by=None, replacement_of=None) -> Ticket:
    ticket = Ticket.objects.create(
        event=event,
        registration=registration,
        user=user,
        token_hash=f"pending-{secrets.token_hex(24)}",
        token_nonce=secrets.token_urlsafe(18),
        issued_by=issued_by,
        replacement_of=replacement_of,
    )
    token = _token_for(ticket)
    Ticket.objects.filter(pk=ticket.pk).update(token_hash=_token_hash(token))
    ticket.token_hash = _token_hash(token)
    return ticket


@transaction.atomic
def issue_ticket_for_registration(registration: Registration, *, actor=None, request=None) -> Ticket:
    if not registration_is_ticket_eligible(registration):
        raise ApiError("NOT_ELIGIBLE", "Only eligible registrations receive tickets.", 409)
    existing = Ticket.objects.filter(registration=registration, status=Ticket.Status.ACTIVE).first()
    if existing:
        return existing
    ticket = _create_ticket(registration.event, registration, registration.user, issued_by=actor)
    audit.record(
        actor=actor or registration.user,
        action_code="ticket.issued",
        target_type="ticket",
        target_id=ticket.pk,
        event_id=registration.event_id,
        request=request,
        after={"registration_id": registration.pk, "reference": ticket_reference(ticket)},
    )
    return ticket


def _ticket_university(user, registration):
    from apps.accounts.services import university_for_display

    return university_for_display(user, registration)


def ticket_payload(ticket: Ticket, *, reveal_token: bool = False) -> dict:
    from apps.accounts.services import avatar_url_for, avatar_variant_for

    user = ticket.user
    registration = ticket.registration
    university = _ticket_university(user, registration)
    payload = {
        "id": ticket.pk,
        "reference": ticket_reference(ticket),
        "event": {"id": ticket.event_id, "name": ticket.event.name, "slug": ticket.event.slug},
        "status": ticket.status,
        "issued_at": ticket.issued_at.isoformat(),
        "revoked_at": ticket.revoked_at.isoformat() if ticket.revoked_at else None,
        "checked_in_at": ticket.checked_in_at.isoformat() if ticket.checked_in_at else None,
        "replacement_of_id": ticket.replacement_of_id,
        "full_name": user.full_name,
        "username": user.username,
        "email": user.email,
        "phone_number": user.phone_number,
        "university": university.short_name if university else "",
        "university_name": university.name if university else "",
        "audience": registration.audience,
        "participation_category": "Competitor" if registration.audience == Registration.Audience.COMPETITOR else "Guest / Attendee",
        "avatar_url": avatar_url_for(user),
        "avatar_variant": avatar_variant_for(user),
    }
    if reveal_token:
        token = _token_for(ticket)
        payload["token"] = token
        payload["qr_svg"] = _qr_svg(token)
        payload["qr_png_url"] = f"/api/v1/tickets/{ticket.pk}/qr.png"
    return payload


def ticket_eligibility(user) -> dict:
    """Backend-authoritative ticket eligibility state.

    Email verification is informational only. It never blocks a ticket.
    Development mode guarantees a usable registration for authenticated
    participants before eligibility is evaluated.
    """
    ensure_participant_access(user)
    registration = (
        Registration.objects.filter(user=user, status__in=ticket_access_statuses())
        .select_related("event", "university", "user")
        .order_by("-submitted_at", "-id")
        .first()
    )
    email_verified = user.email_verified_at is not None
    account_active = account_can_participate(user)
    eligible = bool(registration is not None and account_active)
    if registration is None:
        message = "Tickets become available after you register for the competition."
    elif not account_active:
        message = "Your account must be active to view your ticket."
    else:
        message = ""
    return {
        "registration": registration,
        "eligibility": {
            "account_created": True,
            "email_verified": email_verified,
            "ticket_eligible": eligible,
        },
        "message": message,
    }


def ensure_user_ticket(user) -> Ticket | None:
    ensure_participant_access(user)
    registration = (
        Registration.objects.filter(user=user, status__in=ticket_access_statuses())
        .select_related("event", "user")
        .order_by("-submitted_at", "-id")
        .first()
    )
    if registration is None:
        return None
    active = Ticket.objects.filter(registration=registration, status=Ticket.Status.ACTIVE).first()
    if active:
        return active
    if Ticket.objects.filter(registration=registration).exists():
        return Ticket.objects.filter(registration=registration).order_by("-issued_at", "-id").first()
    return issue_ticket_for_registration(registration)


def staff_ticket_payload(ticket: Ticket, *, include_qr: bool = False) -> dict:
    from apps.accounts.services import avatar_url_for, avatar_variant_for

    registration = ticket.registration
    user = ticket.user
    university = _ticket_university(user, registration)
    checked_in = ticket.status == Ticket.Status.CHECKED_IN or ticket.checked_in_at is not None
    try:
        checkin = ticket.check_in
    except CheckIn.DoesNotExist:
        checkin = None
    checkin_info = None
    if checkin is not None and checkin.reversed_at is None:
        checkin_info = {
            "id": checkin.pk,
            "method": checkin.method,
            "checked_in_at": checkin.checked_in_at.isoformat(),
            "operator_id": checkin.operator_id,
            "operator_name": (checkin.operator.full_name or checkin.operator.username) if checkin.operator_id and checkin.operator else "System",
            "operator_username": checkin.operator.username if checkin.operator_id and checkin.operator else "",
        }
    payload = {
        "id": ticket.pk,
        "reference": ticket_reference(ticket),
        "status": ticket.status,
        "ticket_status": ticket.status,
        "event": {"id": ticket.event_id, "name": ticket.event.name, "slug": ticket.event.slug},
        "full_name": user.full_name,
        "username": user.username,
        "email": user.email,
        "phone_number": user.phone_number,
        "avatar_url": avatar_url_for(user),
        "avatar_variant": avatar_variant_for(user),
        "university": university.short_name if university else "",
        "university_name": university.name if university else "",
        "audience": registration.audience,
        "participation_category": "Competitor" if registration.audience == Registration.Audience.COMPETITOR else "Guest / Attendee",
        "participant_type": "Challenger" if registration.audience == Registration.Audience.COMPETITOR else "Guest",
        "check_in_status": "Checked in" if checked_in else "Not checked in",
        "registration_id": registration.pk,
        "registration_number": registration.registration_number,
        "issued_at": ticket.issued_at.isoformat(),
        "checked_in_at": ticket.checked_in_at.isoformat() if ticket.checked_in_at else None,
        "check_in": checkin_info,
    }
    if include_qr:
        payload["qr_svg"] = _qr_svg(_token_for(ticket))
    return payload


@transaction.atomic
def reissue_ticket(actor, registration_id: int, *, request=None) -> Ticket:
    _require_permission(actor, PermissionCode.TICKET_MANAGE)
    registration = (
        Registration.objects.select_for_update().select_related("event", "user").filter(pk=registration_id).first()
    )
    if registration is None:
        raise ApiError("NOT_FOUND", "Registration not found.", 404)
    if not registration_is_ticket_eligible(registration):
        raise ApiError("NOT_ELIGIBLE", "Only eligible registrations receive tickets.", 409)
    tickets = list(Ticket.objects.select_for_update().filter(registration=registration).order_by("issued_at", "id"))
    if any(ticket.status == Ticket.Status.CHECKED_IN for ticket in tickets):
        raise ApiError(
            "CHECKED_IN_CORRECTION_REQUIRED",
            "Checked-in tickets need the audited dual-authorised correction workflow.",
            409,
        )
    previous = next((t for t in reversed(tickets) if t.status == Ticket.Status.ACTIVE), None)
    if previous is None and tickets:
        previous = tickets[-1]
    now = timezone.now()
    if previous is not None and previous.status == Ticket.Status.ACTIVE:
        previous.status = Ticket.Status.REVOKED
        previous.revoked_at = now
        previous.save(update_fields=["status", "revoked_at"])
    replacement = _create_ticket(
        registration.event, registration, registration.user, issued_by=actor, replacement_of=previous
    )
    audit.record(
        actor=actor,
        action_code="ticket.reissued",
        target_type="ticket",
        target_id=replacement.pk,
        event_id=registration.event_id,
        request=request,
        after={"registration_id": registration.pk, "replaced_ticket_id": previous.pk if previous else None},
    )
    return replacement


def correction_payload(item: TicketCorrectionRequest) -> dict:
    return {
        "id": item.pk,
        "ticket_id": item.ticket_id,
        "event_id": item.event_id,
        "reason": item.reason,
        "status": item.status,
        "requested_by_id": item.requested_by_id,
        "approved_by_id": item.approved_by_id,
        "approved_at": item.approved_at.isoformat() if item.approved_at else None,
        "replacement_ticket_id": item.replacement_ticket_id,
        "created_at": item.created_at.isoformat(),
    }


@transaction.atomic
def request_checkin_correction(actor, ticket_id: int, *, reason: str, request=None) -> TicketCorrectionRequest:
    _require_permission(actor, PermissionCode.TICKET_MANAGE)
    if not _super_admin(actor):
        raise ApiError("FORBIDDEN", "Only a Super Administrator can authorize a checked-in ticket correction.", 403)
    reason = (reason or "").strip()
    if not reason:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"reason": ["A reason is required."]}})
    ticket = Ticket.objects.select_for_update().select_related("event").filter(pk=ticket_id).first()
    if ticket is None:
        raise ApiError("NOT_FOUND", "Ticket not found.", 404)
    if ticket.status != Ticket.Status.CHECKED_IN:
        raise ApiError("NOT_CHECKED_IN", "Only a checked-in ticket needs a correction.", 409)
    if TicketCorrectionRequest.objects.filter(ticket=ticket, status=TicketCorrectionRequest.Status.PENDING).exists():
        raise ApiError("CORRECTION_PENDING", "A correction request already exists for this ticket.", 409)
    item = TicketCorrectionRequest.objects.create(
        ticket=ticket, event=ticket.event, reason=reason[:500], requested_by=actor
    )
    audit.record(
        actor=actor,
        action_code="ticket.correction_requested",
        target_type="ticket_correction",
        target_id=item.pk,
        event_id=ticket.event_id,
        reason=reason,
        request=request,
        after={"ticket_id": ticket.pk},
    )
    return item


@transaction.atomic
def approve_checkin_correction(actor, correction_id: int, *, request=None) -> TicketCorrectionRequest:
    _require_permission(actor, PermissionCode.TICKET_MANAGE)
    if not _super_admin(actor):
        raise ApiError("FORBIDDEN", "Only a Super Administrator can approve a checked-in ticket correction.", 403)
    item = TicketCorrectionRequest.objects.select_for_update().select_related("ticket", "event").filter(pk=correction_id).first()
    if item is None:
        raise ApiError("NOT_FOUND", "Correction request not found.", 404)
    if item.status != TicketCorrectionRequest.Status.PENDING:
        raise ApiError("CORRECTION_NOT_PENDING", "This correction request is no longer pending.", 409)
    if item.requested_by_id == actor.pk:
        raise ApiError("SELF_APPROVAL_FORBIDDEN", "The requester cannot approve this correction.", 403)
    old = Ticket.objects.select_for_update().get(pk=item.ticket_id)
    if old.status != Ticket.Status.CHECKED_IN:
        raise ApiError("NOT_CHECKED_IN", "The original ticket is no longer checked in.", 409)
    replacement = _create_ticket(old.event, old.registration, old.user, issued_by=actor, replacement_of=old)
    # Preserve the original CheckIn row and original ticket state as audit history.
    item.status = TicketCorrectionRequest.Status.APPROVED
    item.approved_by = actor
    item.approved_at = timezone.now()
    item.replacement_ticket = replacement
    item.save(update_fields=["status", "approved_by", "approved_at", "replacement_ticket"])
    audit.record(
        actor=actor,
        action_code="ticket.correction_approved",
        target_type="ticket_correction",
        target_id=item.pk,
        event_id=item.event_id,
        reason=item.reason,
        request=request,
        after={"old_ticket_id": old.pk, "replacement_ticket_id": replacement.pk, "original_checkin_preserved": True},
    )
    return item


def _resolve_ticket_for_checkin(token: str | None, ticket_id: int | None) -> Ticket:
    if token not in (None, ""):
        if not isinstance(token, str):
            raise ApiError("INVALID_CREDENTIAL", "This QR code is not a valid ticket credential.", 400, {"result": "INVALID_CREDENTIAL"})
        cleaned = token.strip()
        if not TOKEN_FORMAT_RE.match(cleaned):
            raise ApiError("INVALID_CREDENTIAL", "This QR code is not a valid ticket credential.", 400, {"result": "INVALID_CREDENTIAL"})
        ticket = (
            Ticket.objects.select_related("event", "registration__university", "user", "user__university")
            .filter(token_hash=_token_hash(cleaned))
            .first()
        )
        if ticket is None:
            raise ApiError(
                "UNKNOWN_TICKET",
                "This ticket was not found. Check that you scanned a KIUT Cyber CTF ticket.",
                404,
                {"result": "UNKNOWN_TICKET"},
            )
        return ticket
    if ticket_id is not None:
        try:
            parsed_id = int(ticket_id)
        except (TypeError, ValueError):
            raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"ticket_id": ["Enter a valid ticket id."]}})
        ticket = Ticket.objects.select_related("event", "registration__university", "user", "user__university").filter(pk=parsed_id).first()
        if ticket is None:
            raise ApiError("UNKNOWN_TICKET", "This ticket was not found.", 404, {"result": "UNKNOWN_TICKET"})
        return ticket
    raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"token": ["Enter a ticket token or ticket id."]}})


def _record_checkin_refusal(actor, *, ticket=None, event_id=None, code: str, result: str = "", request=None) -> None:
    audit.record(
        actor=actor,
        action_code="ticket.checkin_refused",
        target_type="ticket",
        target_id=ticket.pk if ticket is not None else "",
        event_id=event_id or (ticket.event_id if ticket is not None else None),
        reason=code,
        outcome="REFUSED",
        request=request,
        after={"result": result or code, "code": code},
    )


def check_in_ticket(actor, *, token: str | None = None, ticket_id: int | None = None, event_id: int | None = None, method: str = CheckIn.Method.QR, notes: str = "", request=None) -> dict:
    _require_permission(actor, PermissionCode.CHECKIN_PERFORM)
    try:
        reference = _resolve_ticket_for_checkin(token, ticket_id)
    except ApiError as exc:
        _record_checkin_refusal(
            actor,
            code=exc.code,
            result=str(exc.details.get("result", "")) if isinstance(exc.details, dict) else "",
            request=request,
        )
        raise

    ticket_pk = reference.pk
    try:
        with transaction.atomic():
            ticket = (
                Ticket.objects.select_for_update()
                .select_related("event", "registration__university", "user", "user__university")
                .get(pk=ticket_pk)
            )

            def refuse(code: str, message: str, result: str, *, status_code: int = 409, extra: dict | None = None):
                details = {"result": result, "ticket": staff_ticket_payload(ticket, include_qr=True)}
                if extra:
                    details.update(extra)
                raise ApiError(code, message, status_code, details)

            if event_id is not None and ticket.event_id != int(event_id):
                refuse("WRONG_EVENT", "This ticket belongs to a different event.", "WRONG_EVENT", extra={"ticket_event_id": ticket.event_id})
            if ticket.status == Ticket.Status.REVOKED:
                refuse("TICKET_REVOKED", "This ticket has been revoked.", "REVOKED")
            existing_checkin = CheckIn.objects.filter(ticket=ticket).first()
            if ticket.status == Ticket.Status.CHECKED_IN or (existing_checkin is not None and existing_checkin.reversed_at is None):
                refuse(
                    "ALREADY_CHECKED_IN",
                    "This ticket has already been checked in.",
                    "ALREADY_CHECKED_IN",
                    extra={
                        "checked_in_at": ticket.checked_in_at.isoformat() if ticket.checked_in_at else None,
                        "check_in_id": existing_checkin.pk if existing_checkin is not None else None,
                    },
                )
            registration = ticket.registration
            user = ticket.user
            if not registration_is_approved(registration):
                refuse(
                    "TICKET_INELIGIBLE",
                    "This ticket belongs to a registration that is not approved.",
                    "INELIGIBLE",
                    extra={"reason": "REGISTRATION_NOT_APPROVED"},
                )
            if not account_can_participate(user):
                refuse(
                    "TICKET_INELIGIBLE",
                    "This ticket belongs to an inactive account.",
                    "INELIGIBLE",
                    extra={"reason": "ACCOUNT_INACTIVE"},
                )
            now = timezone.now()
            updated = Ticket.objects.filter(pk=ticket.pk, status=Ticket.Status.ACTIVE).update(
                status=Ticket.Status.CHECKED_IN, checked_in_at=now
            )
            if not updated:
                fresh = Ticket.objects.select_related("event", "registration__university", "user", "user__university").get(pk=ticket.pk)
                ticket = fresh
                if fresh.status == Ticket.Status.REVOKED:
                    refuse("TICKET_REVOKED", "This ticket has been revoked.", "REVOKED")
                refuse("ALREADY_CHECKED_IN", "This ticket has already been checked in.", "ALREADY_CHECKED_IN")
            ticket.status = Ticket.Status.CHECKED_IN
            ticket.checked_in_at = now
            chosen_method = method if method in CheckIn.Method.values else CheckIn.Method.MANUAL
            if existing_checkin is not None:
                checkin = existing_checkin
                checkin.event = ticket.event
                checkin.registration = ticket.registration
                checkin.user = ticket.user
                checkin.method = chosen_method
                checkin.operator = actor
                checkin.checked_in_at = now
                checkin.notes = (notes or "")[:255]
                checkin.reversed_at = None
                checkin.reversed_by = None
                checkin.reversal_reason = ""
                checkin.save()
            else:
                checkin = CheckIn.objects.create(
                    ticket=ticket,
                    event=ticket.event,
                    registration=ticket.registration,
                    user=ticket.user,
                    method=chosen_method,
                    operator=actor,
                    checked_in_at=now,
                    notes=(notes or "")[:255],
                )
            audit.record(
                actor=actor,
                action_code="ticket.checked_in",
                target_type="ticket",
                target_id=ticket.pk,
                event_id=ticket.event_id,
                request=request,
                after={"checkin_id": checkin.pk, "method": checkin.method, "reference": ticket_reference(ticket)},
            )
            return {
                "result": "VALID",
                "message": "Check-in successful.",
                "ticket": staff_ticket_payload(ticket, include_qr=True),
                "check_in_id": checkin.pk,
            }
    except ApiError as exc:
        if exc.code in ("WRONG_EVENT", "TICKET_REVOKED", "ALREADY_CHECKED_IN", "TICKET_INELIGIBLE"):
            _record_checkin_refusal(
                actor,
                ticket=reference,
                event_id=reference.event_id,
                code=exc.code,
                result=str(exc.details.get("result", "")) if isinstance(exc.details, dict) else "",
                request=request,
            )
        raise


def lookup_tickets(actor, query: str):
    _require_permission(actor, PermissionCode.CHECKIN_PERFORM)
    query = (query or "").strip()
    if not query:
        return []
    from django.db.models import Q

    qs = Ticket.objects.select_related("event", "registration__university", "user", "user__university").filter(event__state__in=[Event.State.PUBLISHED, Event.State.REGISTRATION_OPEN, Event.State.REGISTRATION_CLOSED, Event.State.ACTIVE, Event.State.FROZEN, Event.State.COMPLETED])
    if TOKEN_FORMAT_RE.match(query):
        # A raw QR credential is resolved by its stored hash only.
        qs = qs.filter(token_hash=_token_hash(query))
    elif query.upper().startswith("TKT-") and query[4:].isdigit():
        qs = qs.filter(pk=int(query[4:]))
    elif query.isdigit():
        qs = qs.filter(Q(pk=int(query)) | Q(registration_id=int(query)))
    else:
        qs = qs.filter(
            Q(user__username__iexact=query)
            | Q(user__email__iexact=query)
            | Q(user__full_name__icontains=query)
            | Q(registration__registration_number_normalized=query.upper())
        )
    return [staff_ticket_payload(ticket, include_qr=True) for ticket in qs.order_by("-issued_at", "-id")[:20]]
