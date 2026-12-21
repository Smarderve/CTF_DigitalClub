"""Backend-authoritative certificate eligibility, issuance and payloads.

Official certificate types:
- COMPETITOR_PARTICIPATION: every eligible competitor with verified participation.
- WINNER: additional certificate for competitors in verified final positions 1-3.
- GUEST_ATTENDANCE: every eligible guest with confirmed venue attendance.
"""

import secrets
from zoneinfo import ZoneInfo

from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.audit import services as audit
from apps.certificates.models import Certificate
from apps.events.models import Event
from apps.registrations.models import Registration, RegistrationStatus
from apps.scoring import services as scoring_services
from apps.submissions.models import Solve
from apps.tickets.models import CheckIn
from common.exceptions import ApiError

COMPLETED_EVENT_STATES = (Event.State.COMPLETED, Event.State.ARCHIVED)
COMPETITOR_WORDING = "for participating as a Competitor in the Capture the Flag challenges at"
GUEST_WORDING = "for attending as a Guest at"
POSITION_LABELS = {1: "1st Position", 2: "2nd Position", 3: "3rd Position"}
TYPE_ORDER = {
    Certificate.CertificateType.COMPETITOR_PARTICIPATION: 0,
    Certificate.CertificateType.WINNER: 1,
    Certificate.CertificateType.GUEST_ATTENDANCE: 2,
}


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


def certificate_payload(certificate: Certificate) -> dict:
    position_label = None
    if certificate.certificate_type == Certificate.CertificateType.WINNER:
        position_label = POSITION_LABELS.get(certificate.position)
    if certificate.certificate_type == Certificate.CertificateType.WINNER:
        category_label = position_label or "Winner"
    elif certificate.category == Certificate.Category.COMPETITOR:
        category_label = "Competitor"
    else:
        category_label = "Guest / Attendee"
    return {
        "id": certificate.pk,
        "reference": certificate.reference,
        "mode": "OFFICIAL",
        "status": certificate.status,
        "certificate_type": certificate.certificate_type,
        "certificate_type_label": certificate.get_certificate_type_display(),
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
        "designations": ["Authorised Signatory", "Event Coordinator"],
    }


def _new_reference(event: Event) -> str:
    prefix = "".join(ch for ch in event.slug.upper() if ch.isalnum())[:12] or "KIUTCTF"
    return f"{prefix}-{secrets.token_hex(4).upper()}"


def _certificate_content(spec: dict) -> tuple[str, str, str, int | None]:
    certificate_type = spec["certificate_type"]
    if certificate_type == Certificate.CertificateType.GUEST_ATTENDANCE:
        return (
            Certificate.CertificateType.GUEST_ATTENDANCE.label,
            Certificate.Category.GUEST,
            GUEST_WORDING,
            None,
        )
    if certificate_type == Certificate.CertificateType.WINNER:
        position = spec.get("position")
        if position not in POSITION_LABELS:
            raise ApiError("CERTIFICATE_ISSUE_FAILED", "Verified winner position is required.", 409)
        return (
            Certificate.CertificateType.WINNER.label,
            Certificate.Category.COMPETITOR,
            f"for achieving the {POSITION_LABELS[position]} in the Capture the Flag competition at",
            position,
        )
    return (
        Certificate.CertificateType.COMPETITOR_PARTICIPATION.label,
        Certificate.Category.COMPETITOR,
        COMPETITOR_WORDING,
        None,
    )


def _issue_certificate(registration: Registration, spec: dict):
    user = registration.user
    event = registration.event
    university = registration.university
    title, category, wording, position = _certificate_content(spec)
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
            )
            audit.record(
                actor=None,
                action_code="certificate.issued",
                target_type="certificate",
                target_id=certificate.pk,
                event_id=event.pk,
                reason="Eligibility confirmed by backend after competition completion and final results authorization",
                after={
                    "reference": certificate.reference,
                    "certificate_type": certificate.certificate_type,
                    "category": certificate.category,
                    "position": certificate.position,
                    "registration_id": registration.pk,
                },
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
    certificate = Certificate.objects.filter(
        pk=pk, user=user, status=Certificate.Status.ISSUED
    ).first()
    if certificate is None:
        raise ApiError("NOT_FOUND", "Certificate not found.", 404)
    return certificate_payload(certificate)
