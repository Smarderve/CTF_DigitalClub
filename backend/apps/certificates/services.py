"""Backend-authoritative certificate eligibility, issuance and payloads.

Official certificate types:
- COMPETITOR_PARTICIPATION: every eligible competitor with verified participation.
- WINNER: additional certificate for competitors in verified final positions 1-3.
- GUEST_ATTENDANCE: every eligible guest with confirmed venue attendance.
"""

import secrets
from urllib.parse import quote
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.audit import services as audit
from apps.certificates.models import Certificate
from apps.certificates.presentation import (
    CATEGORY_LABELS,
    CERTIFICATE_TITLES,
    COMPETITOR_TYPE,
    GUEST_TYPE,
    POSITION_LABELS,
    WINNER_TYPE,
    build_signatories,
    build_wording,
    signatory_designations,
)
from apps.events.models import Event
from apps.registrations.models import Registration, RegistrationStatus
from apps.scoring import services as scoring_services
from apps.submissions.models import Solve
from apps.tickets.models import CheckIn
from common.exceptions import ApiError

COMPLETED_EVENT_STATES = (Event.State.COMPLETED, Event.State.ARCHIVED)
TYPE_ORDER = {
    Certificate.CertificateType.COMPETITOR_PARTICIPATION: 0,
    Certificate.CertificateType.WINNER: 1,
    Certificate.CertificateType.GUEST_ATTENDANCE: 2,
}
SAMPLE_REFERENCE = "SAMPLE-DEMO-0000"


def _event_date(event: Event) -> str:
    moment = event.starts_at or event.completed_at or event.ends_at
    if moment is None:
        return "Date not recorded"
    try:
        zone = ZoneInfo(event.timezone)
    except Exception:
        zone = timezone.get_current_timezone()
    local = timezone.localtime(moment, zone)
    return f"{local.day} {local.strftime('%B %Y')}"


def _primary_registration(user) -> Registration | None:
    return (
        Registration.objects.filter(user=user)
        .select_related("event", "university", "user")
        .order_by("-submitted_at", "-id")
        .first()
    )


def _completion_blocker(event: Event) -> str:
    if event.state not in COMPLETED_EVENT_STATES:
        return "Official certificates become available after the competition is completed."
    if event.results_published_at is None:
        return "Official certificates become available after final results are authorized."
    return ""


def verified_winner_position(event: Event, user) -> int | None:
    """Return 1, 2 or 3 only when the official final standings place this competitor there.

    Standings come from the authoritative scoring service (including opted-out
    participants) after the event is completed and final results are authorized.
    A winner must also have at least one verified solve.
    """
    if event.state not in COMPLETED_EVENT_STATES or event.results_published_at is None:
        return None
    if not Solve.objects.filter(event=event, user=user).exists():
        return None
    standings = scoring_services.leaderboard(event, public=False)
    for row in standings:
        if row["rank"] > 3:
            break
        if row.get("user_id") == user.pk:
            if row["rank"] in POSITION_LABELS and row.get("solves", 0) > 0:
                return row["rank"]
            return None
    return None


def evaluate_eligibility(user, registration: Registration | None = None) -> dict:
    """Evaluate official certificate eligibility without issuing anything.

    Returns the full list of certificate specifications the account qualifies for.
    """
    registration = registration or _primary_registration(user)
    if registration is None:
        return {
            "eligible": False,
            "reason": "No registration was found for this account.",
            "registration": None,
            "certificates": [],
        }
    event = registration.event
    blocker = _completion_blocker(event)
    if blocker:
        return {"eligible": False, "reason": blocker, "registration": registration, "certificates": []}
    if registration.status != RegistrationStatus.APPROVED:
        return {
            "eligible": False,
            "reason": "An approved registration is required for an official certificate.",
            "registration": registration,
            "certificates": [],
        }
    if not user.is_active or user.account_status != "ACTIVE":
        return {
            "eligible": False,
            "reason": "Your account must be active to receive an official certificate.",
            "registration": registration,
            "certificates": [],
        }

    if registration.audience == Registration.Audience.GUEST:
        attended = CheckIn.objects.filter(event=event, user=user).exists()
        if not attended:
            return {
                "eligible": False,
                "reason": "Guest attendance certificates are issued after confirmed venue attendance.",
                "registration": registration,
                "certificates": [],
            }
        return {
            "eligible": True,
            "reason": "",
            "registration": registration,
            "certificates": [
                {
                    "certificate_type": Certificate.CertificateType.GUEST_ATTENDANCE,
                    "category": Certificate.Category.GUEST,
                    "position": None,
                }
            ],
        }

    if registration.audience != Registration.Audience.COMPETITOR:
        return {
            "eligible": False,
            "reason": "This registration type is not eligible for an official certificate.",
            "registration": registration,
            "certificates": [],
        }

    participated = Solve.objects.filter(event=event, user=user).exists()
    if not participated:
        return {
            "eligible": False,
            "reason": "Competitor certificates are issued after verified participation in the challenges.",
            "registration": registration,
            "certificates": [],
        }

    certificates = [
        {
            "certificate_type": Certificate.CertificateType.COMPETITOR_PARTICIPATION,
            "category": Certificate.Category.COMPETITOR,
            "position": None,
        }
    ]
    position = verified_winner_position(event, user)
    if position is not None:
        certificates.append(
            {
                "certificate_type": Certificate.CertificateType.WINNER,
                "category": Certificate.Category.COMPETITOR,
                "position": position,
            }
        )
    return {"eligible": True, "reason": "", "registration": registration, "certificates": certificates}


def certificate_verification_url(reference: str) -> str:
    base = (getattr(settings, "CERTIFICATE_PUBLIC_BASE_URL", "") or "http://127.0.0.1:5173").rstrip("/")
    return f"{base}/verify/certificate/{quote(reference, safe='')}"


def certificate_payload(certificate: Certificate) -> dict:
    signatories = certificate.signatories or build_signatories(certificate.event)
    position_label = None
    if certificate.certificate_type == Certificate.CertificateType.WINNER:
        position_label = POSITION_LABELS.get(certificate.position)
    if certificate.certificate_type == Certificate.CertificateType.WINNER:
        category_label = position_label or "Winner"
    elif certificate.category == Certificate.Category.COMPETITOR:
        category_label = CATEGORY_LABELS["COMPETITOR"]
    else:
        category_label = CATEGORY_LABELS["GUEST"]
    return {
        "id": certificate.pk,
        "reference": certificate.reference,
        "mode": "OFFICIAL",
        "status": certificate.status,
        "certificate_type": certificate.certificate_type,
        "certificate_type_label": CERTIFICATE_TITLES.get(certificate.certificate_type, certificate.title),
        "title": certificate.title,
        "category": certificate.category,
        "category_label": category_label,
        "position": certificate.position if certificate.certificate_type == Certificate.CertificateType.WINNER else None,
        "position_label": position_label,
        "participant_name": certificate.participant_name,
        "university": certificate.university_name,
        "university_short_name": certificate.university_short_name,
        "event_name": certificate.event_name,
        "event_date": certificate.event_date,
        "wording": certificate.wording,
        "issued_at": certificate.issued_at.isoformat(),
        "signatories": signatories,
        "designations": signatory_designations(signatories),
        "verification_url": certificate_verification_url(certificate.reference),
        "pdf_url": f"/api/v1/certificates/{certificate.pk}/pdf/",
    }


def _new_reference(event: Event) -> str:
    prefix = "".join(ch for ch in event.slug.upper() if ch.isalnum())[:12] or "KIUTCTF"
    return f"{prefix}-{secrets.token_hex(4).upper()}"


def _certificate_content(spec: dict, event_name: str) -> tuple[str, str, str, int | None]:
    certificate_type = spec["certificate_type"]
    if certificate_type == Certificate.CertificateType.GUEST_ATTENDANCE:
        return (
            CERTIFICATE_TITLES[GUEST_TYPE],
            Certificate.Category.GUEST,
            build_wording(GUEST_TYPE, event_name),
            None,
        )
    if certificate_type == Certificate.CertificateType.WINNER:
        position = spec.get("position")
        if position not in POSITION_LABELS:
            raise ApiError("CERTIFICATE_ISSUE_FAILED", "Verified winner position is required.", 409)
        return (
            CERTIFICATE_TITLES[WINNER_TYPE],
            Certificate.Category.COMPETITOR,
            build_wording(WINNER_TYPE, event_name, position),
            position,
        )
    return (
        CERTIFICATE_TITLES[COMPETITOR_TYPE],
        Certificate.Category.COMPETITOR,
        build_wording(COMPETITOR_TYPE, event_name),
        None,
    )


def _issue_certificate(registration: Registration, spec: dict, *, actor=None, request=None):
    user = registration.user
    event = registration.event
    university = registration.university
    title, category, wording, position = _certificate_content(spec, event.name)
    signatories = build_signatories(event)
    certificate_type = spec["certificate_type"]
    for _ in range(5):
        reference = _new_reference(event)
        if not Certificate.objects.filter(reference=reference).exists():
            break
    else:
        raise ApiError("CERTIFICATE_ISSUE_FAILED", "The certificate could not be issued. Try again.", 503)
    try:
        with transaction.atomic():
            certificate = Certificate.objects.create(
                event=event,
                user=user,
                registration=registration,
                reference=reference,
                certificate_type=certificate_type,
                title=title,
                category=category,
                position=position,
                participant_name=user.full_name,
                university_name=university.name,
                university_short_name=university.short_name,
                event_name=event.name,
                event_date=_event_date(event),
                wording=wording,
                signatories=signatories,
            )
            audit.record(
                actor=actor,
                action_code="certificate.issued",
                target_type="certificate",
                target_id=certificate.pk,
                event_id=event.pk,
                reason=(
                    "Issued by authorised certificate administrator after eligibility review"
                    if actor is not None
                    else "Eligibility confirmed by backend after competition completion and final results authorization"
                ),
                request=request,
                after={
                    "reference": certificate.reference,
                    "certificate_type": certificate.certificate_type,
                    "category": certificate.category,
                    "position": certificate.position,
                    "registration_id": registration.pk,
                },
            )
            from apps.notifications import services as notification_services

            notification_services.notify(
                user=user,
                event=event,
                kind="CERTIFICATES",
                category="CERTIFICATES",
                title="Certificate Available",
                message=(
                    f"Your {certificate.title} for {event.name} is now available. "
                    "Visit the Certificates section to view and download it."
                ),
                action_url="/certificates",
                data={"certificate_id": certificate.pk, "reference": certificate.reference},
                dedupe_key=f"certificate-issued:{certificate.pk}",
            )
            return certificate
    except IntegrityError:
        existing = Certificate.objects.filter(
            event=event, user=user, certificate_type=certificate_type
        ).first()
        if existing is not None:
            return existing
        raise ApiError("CERTIFICATE_ISSUE_FAILED", "The certificate could not be issued. Try again.", 503)


def _sorted_issued_certificates(certificates: list[Certificate]) -> list[Certificate]:
    return sorted(certificates, key=lambda item: (TYPE_ORDER.get(item.certificate_type, 9), item.id))


def official_certificate_state(user) -> dict:
    """Return all issued official certificates, issuing missing eligible types."""
    registration = _primary_registration(user)
    if registration is None:
        return {
            "available": False,
            "reason": "No registration was found for this account.",
            "certificates": [],
        }
    event = registration.event
    eligibility = evaluate_eligibility(user, registration)
    if not eligibility["eligible"]:
        existing = list(
            Certificate.objects.filter(event=event, user=user, status=Certificate.Status.ISSUED)
        )
        if existing:
            return {
                "available": True,
                "reason": "",
                "certificates": [certificate_payload(item) for item in _sorted_issued_certificates(existing)],
            }
        return {"available": False, "reason": eligibility["reason"], "certificates": []}

    for spec in eligibility["certificates"]:
        existing = Certificate.objects.filter(
            event=event, user=user, certificate_type=spec["certificate_type"]
        ).first()
        if existing is None:
            _issue_certificate(registration, spec)

    issued = list(
        Certificate.objects.filter(event=event, user=user, status=Certificate.Status.ISSUED)
    )
    if not issued:
        return {
            "available": False,
            "reason": "This certificate is no longer active. Contact the organisers.",
            "certificates": [],
        }
    return {
        "available": True,
        "reason": "",
        "certificates": [certificate_payload(item) for item in _sorted_issued_certificates(issued)],
    }


def participant_certificate(user, pk: int) -> dict:
    certificate = Certificate.objects.select_related("event").filter(
        pk=pk, user=user, status=Certificate.Status.ISSUED
    ).first()
    if certificate is None:
        raise ApiError("NOT_FOUND", "Certificate not found.", 404)
    return certificate_payload(certificate)


def public_verification_payload(reference: str) -> dict:
    """Public certificate verification data; never exposes private identity data."""
    reference = (reference or "").strip()
    if reference.upper().startswith("SAMPLE-DEMO"):
        return {
            "valid": False,
            "sample": True,
            "status": "SAMPLE",
            "reference": reference.upper(),
            "certificate_type": COMPETITOR_TYPE,
            "certificate_type_label": "Sample Certificate Preview",
            "title": "Certificate Sample Preview",
            "category": "COMPETITOR",
            "category_label": "Sample Participant",
            "position": None,
            "position_label": None,
            "participant_name": "Amani Z. Mfano (Sample Participant)",
            "university": "Sample University — Demonstration Only",
            "event_name": "KIUT Cyber Competition — Sample Preview",
            "event_date": "Sample only",
            "issued_at": None,
            "revoked_at": None,
            "verification_url": certificate_verification_url(reference.upper()),
        }
    certificate = (
        Certificate.objects.select_related("event")
        .filter(reference=reference)
        .first()
    )
    if certificate is None:
        raise ApiError("NOT_FOUND", "Certificate not found.", 404)
    payload = certificate_payload(certificate)
    payload.update(
        {
            "valid": certificate.status == Certificate.Status.ISSUED,
            "sample": False,
            "revoked_at": certificate.revoked_at.isoformat() if certificate.revoked_at else None,
        }
    )
    return payload


def participant_certificate_pdf(user, pk: int) -> bytes:
    certificate = Certificate.objects.select_related("event", "event__responsible_administrator").filter(
        pk=pk, user=user, status=Certificate.Status.ISSUED
    ).first()
    if certificate is None:
        raise ApiError("NOT_FOUND", "Certificate not found.", 404)
    from apps.certificates.pdf import render_certificate_pdf

    return render_certificate_pdf(certificate_payload(certificate))


def sample_certificate_pdf(certificate_type: str, position: int | None = None) -> bytes:
    from apps.certificates.pdf import render_certificate_pdf

    normalized = certificate_type.upper()
    if normalized == Certificate.CertificateType.WINNER:
        normalized = WINNER_TYPE
        if position not in POSITION_LABELS:
            position = 1
    elif normalized == Certificate.CertificateType.GUEST_ATTENDANCE:
        normalized = GUEST_TYPE
        position = None
    elif normalized == Certificate.CertificateType.COMPETITOR_PARTICIPATION:
        normalized = COMPETITOR_TYPE
        position = None
    else:
        raise ApiError("NOT_FOUND", "Sample certificate not found.", 404)
    event_name = "KIUT Cyber Competition"
    title = CERTIFICATE_TITLES[normalized]
    category = "GUEST" if normalized == GUEST_TYPE else "COMPETITOR"
    if normalized == WINNER_TYPE:
        category_label = POSITION_LABELS[position]
        position_label = POSITION_LABELS[position]
    elif normalized == GUEST_TYPE:
        category_label = CATEGORY_LABELS["GUEST"]
        position_label = None
    else:
        category_label = CATEGORY_LABELS["COMPETITOR"]
        position_label = None
    sample = {
        "id": 0,
        "reference": SAMPLE_REFERENCE,
        "mode": "SAMPLE",
        "status": "SAMPLE",
        "certificate_type": normalized,
        "certificate_type_label": title,
        "title": title,
        "category": category,
        "category_label": category_label,
        "position": position,
        "position_label": position_label,
        "participant_name": "Amani Z. Mfano",
        "university": "Sample University — Demonstration Only",
        "university_short_name": "SAMPLE",
        "event_name": event_name,
        "event_date": "21 December 2026",
        "wording": build_wording(normalized, event_name, position),
        "issued_at": "2026-12-21T10:00:00+00:00",
        "signatories": [
            {"name": "Sample Signatory", "role": "Authorised Signatory"},
            {"name": "Sample Coordinator", "role": "Event Coordinator"},
        ],
        "designations": ["Authorised Signatory", "Event Coordinator"],
        "verification_url": certificate_verification_url(SAMPLE_REFERENCE),
    }
    return render_certificate_pdf(sample)


def preview_certificate_pdf(registration: Registration, spec: dict) -> bytes:
    """Render an official-template preview without creating a database record."""
    from apps.certificates.pdf import render_certificate_pdf

    user = registration.user
    event = registration.event
    university = registration.university
    title, category, wording, position = _certificate_content(spec, event.name)
    signatories = build_signatories(event)
    certificate_type = spec["certificate_type"]
    if certificate_type == Certificate.CertificateType.WINNER:
        category_label = POSITION_LABELS.get(position) or "Winner"
        position_label = POSITION_LABELS.get(position)
    elif category == Certificate.Category.COMPETITOR:
        category_label = CATEGORY_LABELS["COMPETITOR"]
        position_label = None
    else:
        category_label = CATEGORY_LABELS["GUEST"]
        position_label = None
    reference = "PREVIEW-" + event.slug.upper().replace("-", "")[:10]
    payload = {
        "id": 0,
        "reference": reference,
        "mode": "PREVIEW",
        "status": "PREVIEW",
        "certificate_type": certificate_type,
        "certificate_type_label": title,
        "title": title,
        "category": category,
        "category_label": category_label,
        "position": position,
        "position_label": position_label,
        "participant_name": user.full_name,
        "university": university.name,
        "university_short_name": university.short_name,
        "event_name": event.name,
        "event_date": _event_date(event),
        "wording": wording,
        "issued_at": timezone.now().isoformat(),
        "signatories": signatories,
        "designations": signatory_designations(signatories),
        "verification_url": certificate_verification_url(reference),
    }
    return render_certificate_pdf(payload)


def issue_eligible_certificate_specs(actor, registration: Registration, *, request=None) -> tuple[list[Certificate], list[dict]]:
    """Issue all missing eligible certificate types for one registration.

    Requires certificate.manage. Existing certificates for a type are preserved
    and reported as skipped so issuance is idempotent and never duplicates.
    """
    from django.conf import settings as django_settings

    if actor is None or not getattr(actor, "is_authenticated", False):
        raise ApiError("NOT_AUTHENTICATED", "Authentication is required.", 401)
    if not actor.has_permission("certificate.manage"):
        raise ApiError("FORBIDDEN", "You do not have permission to manage certificates.", 403)
    from common.policy import development_mode

    if not actor.has_confirmed_mfa and not development_mode():
        raise ApiError("MFA_REQUIRED", "Multi-factor authentication is required for administrative access.", 403)
    eligibility = evaluate_eligibility(registration.user, registration)
    if not eligibility["eligible"]:
        raise ApiError("NOT_ELIGIBLE", eligibility["reason"], 409)
    issued: list[Certificate] = []
    skipped: list[dict] = []
    for spec in eligibility["certificates"]:
        existing = Certificate.objects.filter(
            event=registration.event,
            user=registration.user,
            certificate_type=spec["certificate_type"],
        ).first()
        if existing is not None:
            skipped.append({"certificate_type": spec["certificate_type"], "reference": existing.reference, "status": existing.status})
            continue
        certificate = _issue_certificate(registration, spec, actor=actor, request=request)
        issued.append(certificate)
    return issued, skipped


@transaction.atomic
def revoke_certificate(actor, certificate_id: int, *, reason: str, request=None) -> Certificate:
    if actor is None or not getattr(actor, "is_authenticated", False):
        raise ApiError("NOT_AUTHENTICATED", "Authentication is required.", 401)
    if not actor.has_permission("certificate.manage"):
        raise ApiError("FORBIDDEN", "You do not have permission to manage certificates.", 403)
    from common.policy import development_mode

    if not actor.has_confirmed_mfa and not development_mode():
        raise ApiError("MFA_REQUIRED", "Multi-factor authentication is required for administrative access.", 403)
    reason = (reason or "").strip()
    if not reason:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"reason": ["A reason is required to revoke a certificate."]}})
    certificate = Certificate.objects.select_for_update().select_related("event").filter(pk=certificate_id).first()
    if certificate is None:
        raise ApiError("NOT_FOUND", "Certificate not found.", 404)
    if certificate.status == Certificate.Status.REVOKED:
        raise ApiError("ALREADY_REVOKED", "This certificate is already revoked.", 409)
    certificate.status = Certificate.Status.REVOKED
    certificate.revoked_at = timezone.now()
    certificate.save(update_fields=["status", "revoked_at"])
    audit.record(
        actor=actor,
        action_code="certificate.revoked",
        target_type="certificate",
        target_id=certificate.pk,
        event_id=certificate.event_id,
        reason=reason[:255],
        request=request,
        before={"status": Certificate.Status.ISSUED, "reference": certificate.reference},
        after={"status": Certificate.Status.REVOKED, "revoked_at": certificate.revoked_at.isoformat()},
    )
    return certificate
