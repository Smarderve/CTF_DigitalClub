"""Backend-authoritative administration operations for the KIUT Cyber Competition.

This module holds dashboard metrics, user administration, global search,
certificate management views and report exports. All data comes from existing
domain models and services; nothing here fabricates statistics.
"""

from __future__ import annotations

import csv
import io
import secrets
from datetime import timedelta

from django.contrib.sessions.models import Session
from django.db import transaction
from django.db.models import Count, Q
from django.utils import timezone

from apps.accounts.models import PermissionGrant, RoleAssignment, User
from apps.accounts.roles import PermissionCode
from apps.accounts.services import avatar_url_for, avatar_variant_for
from apps.announcements.models import Announcement
from apps.audit import services as audit
from apps.audit.models import AuditLog
from apps.certificates import services as cert_services
from apps.certificates.models import Certificate
from apps.challenges.categories import CATEGORY_DEFINITIONS
from apps.challenges.models import Challenge
from apps.events.models import Event
from apps.progression import services as progression_services
from apps.registrations.models import Registration, RegistrationStatus
from apps.scoring import services as scoring_services
from apps.scoring.models import ScoreAdjustment, ScoreLedger
from apps.submissions.models import Solve, Submission
from apps.tickets import services as ticket_services
from apps.tickets.admin_services import checkin_payload
from apps.tickets.models import CheckIn, Ticket, TicketCorrectionRequest
from common.exceptions import ApiError
from common.policy import development_mode


def _require(actor, code: str) -> None:
    if actor is None or not getattr(actor, "is_authenticated", False):
        raise ApiError("NOT_AUTHENTICATED", "Authentication is required.", 401)
    if not actor.is_active or actor.account_status != User.AccountStatus.ACTIVE:
        raise ApiError("ACCOUNT_INACTIVE", "This account is not active.", 403)
    if not actor.has_permission(code):
        raise ApiError("FORBIDDEN", "You do not have permission to perform this action.", 403)


def _has_any(actor, *codes: str) -> bool:
    return any(actor.has_permission(code) for code in codes)


def _event_for(params=None) -> Event | None:
    params = params or {}
    event_ref = params.get("event")
    if event_ref:
        if str(event_ref).isdigit():
            return Event.objects.filter(pk=int(event_ref)).first()
        return Event.objects.filter(slug=event_ref).first()
    return Event.objects.order_by("-id").first()


def _int_param(params, key: str, default: int, minimum: int = 1, maximum: int = 100) -> int:
    try:
        return min(max(int(params.get(key, default)), minimum), maximum)
    except (TypeError, ValueError):
        return default


def _iso(value):
    return value.isoformat() if value else None


def _university_payload(university) -> dict | None:
    if university is None:
        return None
    return {"id": university.pk, "name": university.name, "short_name": university.short_name}


def _roles_for(user: User) -> list[str]:
    return sorted(RoleAssignment.objects.filter(user=user, revoked_at__isnull=True).values_list("role", flat=True))


def _grants_for(user: User) -> list[str]:
    return sorted(
        PermissionGrant.objects.filter(user=user, revoked_at__isnull=True).values_list("permission_code", flat=True)
    )


def dashboard_payload() -> dict:
    now = timezone.now()
    event = Event.objects.order_by("-id").first()
    scope = {"event": event} if event else {}

    is_admin_q = (
        Q(account_category=User.AccountCategory.ADMINISTRATOR)
        | Q(role_assignments__revoked_at__isnull=True)
        | Q(permission_grants__revoked_at__isnull=True)
    )
    admin_ids = set(User.objects.filter(is_admin_q).values_list("pk", flat=True))
    users_total = User.objects.count()
    users = {
        "total": users_total,
        "competitors": User.objects.filter(account_category=User.AccountCategory.COMPETITOR, is_active=True)
        .exclude(pk__in=admin_ids)
        .count(),
        "guests": User.objects.filter(account_category=User.AccountCategory.GUEST, is_active=True)
        .exclude(pk__in=admin_ids)
        .count(),
        "administrators": len(admin_ids),
    }

    registrations = Registration.objects.filter(**scope)
    app_counts = {
        "pending": registrations.filter(
            status__in=[
                RegistrationStatus.SUBMITTED,
                RegistrationStatus.SLOT_RESERVED,
                RegistrationStatus.UNDER_REVIEW,
            ]
        ).count(),
        "approved": registrations.filter(status=RegistrationStatus.APPROVED).count(),
        "rejected": registrations.filter(status=RegistrationStatus.REJECTED).count(),
        "expired": registrations.filter(status=RegistrationStatus.EXPIRED).count(),
        "cancelled": registrations.filter(status=RegistrationStatus.CANCELLED).count(),
        "total": registrations.count(),
    }

    challenges_qs = Challenge.objects.filter(**scope)
    challenge_counts = {
        "total": challenges_qs.count(),
        "published": challenges_qs.filter(state=Challenge.State.PUBLISHED).count(),
        "draft": challenges_qs.filter(state=Challenge.State.DRAFT).count(),
        "archived": challenges_qs.filter(state=Challenge.State.DISABLED).count(),
        "blocked": challenges_qs.filter(state=Challenge.State.BLOCKED).count(),
    }
    category_rows = {
        row["category__slug"]: row
        for row in challenges_qs.values("category__slug").annotate(
            count=Count("id"),
            published_count=Count("id", filter=Q(state=Challenge.State.PUBLISHED)),
        )
    }
    challenge_counts["by_category"] = [
        {
            "slug": item["slug"],
            "name": item["name"],
            "count": category_rows.get(item["slug"], {}).get("count", 0),
            "published": category_rows.get(item["slug"], {}).get("published_count", 0),
        }
        for item in CATEGORY_DEFINITIONS
    ]

    tickets_qs = Ticket.objects.filter(**scope)
    tickets = {
        "issued": tickets_qs.count(),
        "verified": tickets_qs.filter(status=Ticket.Status.CHECKED_IN).count(),
        "not_checked_in": tickets_qs.filter(status=Ticket.Status.ACTIVE).count(),
        "revoked": tickets_qs.filter(status=Ticket.Status.REVOKED).count(),
    }

    certs_qs = Certificate.objects.filter(**scope)
    certificates = {
        "issued": certs_qs.filter(status=Certificate.Status.ISSUED).count(),
        "revoked": certs_qs.filter(status=Certificate.Status.REVOKED).count(),
        "pending_issuance": 0,
        "eligible_without": 0,
        "eligible_recipients": 0,
    }
    eligible_rows = []
    if event is not None:
        approved_regs = (
            Registration.objects.filter(event=event, status=RegistrationStatus.APPROVED)
            .select_related("user", "university", "event")
        )
        existing_certs = {}
        for cert in Certificate.objects.filter(event=event).only("user_id", "certificate_type", "status"):
            existing_certs.setdefault(cert.user_id, {})[cert.certificate_type] = cert.status
        for reg in approved_regs:
            if reg.user.is_administrator or reg.user.account_status != User.AccountStatus.ACTIVE:
                continue
            eligibility = cert_services.evaluate_eligibility(reg.user, reg)
            if not eligibility["eligible"]:
                continue
            certificates["eligible_recipients"] += 1
            issued_types = existing_certs.get(reg.user_id, {})
            missing = [
                spec for spec in eligibility["certificates"]
                if spec["certificate_type"] not in issued_types
            ]
            if missing:
                certificates["pending_issuance"] += len(missing)
                certificates["eligible_without"] += 1
                eligible_rows.append((reg, eligibility))

    submits_qs = Submission.objects.filter(**scope)
    solves_qs = Solve.objects.filter(**scope)
    activity = {
        "successful_submissions": solves_qs.count(),
        "incorrect_submissions": submits_qs.filter(result=Submission.Result.INCORRECT).count(),
        "active_competitors": solves_qs.filter(solved_at__gte=now - timedelta(days=7)).values("user_id").distinct().count(),
        "total_solvers": solves_qs.values("user_id").distinct().count(),
        "leaderboard_entries": scoring_services.leaderboard(event, public=False).__len__() if event else 0,
    }

    pending_adjustments = ScoreAdjustment.objects.filter(status=ScoreAdjustment.Status.PENDING, **scope).count()
    pending_corrections = TicketCorrectionRequest.objects.filter(
        status=TicketCorrectionRequest.Status.PENDING, **scope
    ).count()

    attention = []
    if app_counts["pending"]:
        attention.append({
            "key": "applications", "label": "Applications awaiting review", "count": app_counts["pending"],
            "url": "/admin/registrations?status=SUBMITTED", "severity": "warning",
        })
    if challenge_counts["draft"]:
        attention.append({
            "key": "draft_challenges", "label": "Challenges still in draft", "count": challenge_counts["draft"],
            "url": "/admin/challenges?state=DRAFT", "severity": "info",
        })
    if certificates["pending_issuance"]:
        attention.append({
            "key": "certificates", "label": "Eligible certificates awaiting issuance", "count": certificates["pending_issuance"],
            "url": "/admin/certificates?filter=pending", "severity": "warning",
        })
    if pending_adjustments:
        attention.append({
            "key": "score_adjustments", "label": "Pending score adjustments", "count": pending_adjustments,
            "url": "/admin/scoring", "severity": "warning",
        })
    if pending_corrections:
        attention.append({
            "key": "ticket_corrections", "label": "Pending ticket corrections", "count": pending_corrections,
            "url": "/admin/tickets", "severity": "warning",
        })
    if tickets["not_checked_in"] and tickets["issued"]:
        attention.append({
            "key": "checkin_remaining", "label": "Tickets not yet checked in", "count": tickets["not_checked_in"],
            "url": "/admin/tickets", "severity": "info",
        })

    recent = []

    def push(kind, title, subtitle, when, url):
        if when:
            recent.append({
                "type": kind, "title": title, "subtitle": subtitle,
                "timestamp": when.isoformat(), "url": url,
            })

    for reg in (
        Registration.objects.filter(**scope).select_related("user", "university").order_by("-submitted_at")[:6]
    ):
        push("registration", f"{reg.user.full_name} — {reg.get_audience_display()}", f"Application {reg.get_status_display()} · {reg.university.short_name}", reg.submitted_at, f"/admin/registrations/{reg.pk}")
    for solve in (
        Solve.objects.filter(**scope).select_related("user", "challenge", "registration__university").order_by("-solved_at")[:8]
    ):
        title = f"First Blood: {solve.challenge.title}" if solve.is_first_blood else f"Solved: {solve.challenge.title}"
        push("submission", title, f"{solve.user.full_name} · +{solve.awarded_points} pts", solve.solved_at, f"/admin/challenges/{solve.challenge_id}")
    for checkin in (
        CheckIn.objects.filter(**scope).select_related("user", "ticket", "operator").order_by("-checked_in_at")[:6]
    ):
        push("checkin", f"Ticket checked in: {checkin.user.full_name}", f"{ticket_services.ticket_reference(checkin.ticket)} · {checkin.get_method_display()}", checkin.checked_in_at, "/admin/tickets")
    for cert in Certificate.objects.filter(**scope).select_related("user").order_by("-issued_at")[:6]:
        push("certificate", f"Certificate issued: {cert.title}", cert.user.full_name, cert.issued_at, "/admin/certificates")
    for ann in Announcement.objects.filter(**scope).order_by("-published_at", "-created_at")[:5]:
        push("announcement", f"Announcement: {ann.title}", ann.get_status_display(), ann.published_at or ann.created_at, "/admin/announcements")
    recent.sort(key=lambda item: item["timestamp"], reverse=True)
    recent = recent[:18]

    today = timezone.localdate()
    registrations_chart = []
    for offset in range(13, -1, -1):
        day = today - timedelta(days=offset)
        count = registrations.filter(submitted_at__date=day).count()
        registrations_chart.append({"date": day.isoformat(), "label": day.strftime("%d %b"), "count": count})

    university_rows = list(
        registrations.filter(status=RegistrationStatus.APPROVED)
        .values("university__short_name", "university__name")
        .annotate(count=Count("id"))
        .order_by("-count")
    )
    university_chart = [
        {"label": row["university__short_name"] or row["university__name"], "name": row["university__name"], "count": row["count"]}
        for row in university_rows
    ]

    challenge_chart = [
        {
            "id": item.pk, "title": item.title, "category": item.category.name, "category_slug": item.category.slug,
            "solve_count": item.solve_count,
            "attempts": Submission.objects.filter(challenge=item).count(),
            "first_blood": item.first_blood_user.username if item.first_blood_user_id and item.first_blood_user else None,
        }
        for item in challenges_qs.select_related("first_blood_user", "category").order_by("-solve_count", "order")[:10]
    ]

    event_status = None
    if event:
        event_status = {
            "id": event.pk, "name": event.name, "slug": event.slug, "state": event.state,
            "state_label": event.get_state_display(),
            "registration_window_open": event.registration_window_open(now),
            "registration_reason": event.registration_window_reason(now),
            "registration_opens_at": _iso(event.registration_opens_at),
            "registration_closes_at": _iso(event.registration_closes_at),
            "starts_at": _iso(event.starts_at),
            "ends_at": _iso(event.ends_at),
            "starts_on": event.starts_at.date().isoformat() if event.starts_at else None,
            "timezone": event.timezone,
            "leaderboard_public": not event.scoreboard_freeze_enabled or event.results_published_at is not None,
            "scoreboard_freeze_enabled": event.scoreboard_freeze_enabled,
            "results_published_at": _iso(event.results_published_at),
            "published_challenges": challenge_counts["published"],
            "challenges_available": True,
            "first_blood_bonus_points": event.first_blood_bonus_points,
            "competitor_capacity": event.competitor_capacity,
            "guest_capacity": event.guest_capacity,
        }

    return {
        "event": event_status,
        "generated_at": now.isoformat(),
        "users": users,
        "applications": app_counts,
        "challenges": challenge_counts,
        "tickets": tickets,
        "certificates": certificates,
        "activity": activity,
        "attention": attention,
        "recent_activity": recent,
        "charts": {
            "registrations_over_time": registrations_chart,
            "participants_by_university": university_chart,
            "challenge_activity": challenge_chart,
            "ticket_progress": {
                "issued": tickets["issued"], "verified": tickets["verified"],
                "remaining": tickets["not_checked_in"],
            },
            "certificate_progress": {
                "eligible": certificates["eligible_recipients"],
                "issued": certificates["issued"], "pending": certificates["pending_issuance"],
            },
        },
        "operational": {
            "pending_score_adjustments": pending_adjustments,
            "pending_ticket_corrections": pending_corrections,
            "checkins_today": CheckIn.objects.filter(reversed_at__isnull=True, checked_in_at__date=today, **scope).count(),
        },
    }


def _user_row(user: User) -> dict:
    return {
        "id": user.pk,
        "avatar_url": avatar_url_for(user),
        "avatar_variant": avatar_variant_for(user),
        "full_name": user.full_name,
        "username": user.username,
        "email": user.email,
        "phone_number": user.phone_number,
        "university": _university_payload(user.university),
        "account_category": user.account_category,
        "effective_category": user.effective_category,
        "is_administrator": user.is_administrator,
        "account_status": user.account_status,
        "is_active": user.is_active,
        "registration_number": user.registration_number,
        "email_verified": user.email_verified_at is not None,
        "created_at": user.created_at.isoformat(),
        "last_login_at": _iso(user.last_login_at),
        "roles": _roles_for(user),
        "permissions_individual": _grants_for(user),
    }


def admin_users_payload(actor, params) -> dict:
    _require(actor, PermissionCode.PARTICIPANT_MANAGE)
    qs = User.objects.select_related("university")
    category = (params.get("category") or "").upper()
    admin_q = (
        Q(account_category=User.AccountCategory.ADMINISTRATOR)
        | Q(role_assignments__revoked_at__isnull=True)
        | Q(permission_grants__revoked_at__isnull=True)
    )
    if category in ("ADMINISTRATOR", "ADMINISTRATORS", "ADMIN"):
        qs = qs.filter(admin_q).distinct()
    elif category in ("COMPETITOR", "COMPETITORS"):
        qs = qs.filter(account_category=User.AccountCategory.COMPETITOR).exclude(admin_q).distinct()
    elif category in ("GUEST", "GUESTS"):
        qs = qs.filter(account_category=User.AccountCategory.GUEST).exclude(admin_q).distinct()
    elif category in ("OTHER", "PENDING"):
        qs = qs.exclude(account_category=User.AccountCategory.ADMINISTRATOR).exclude(admin_q).distinct()

    query = (params.get("q") or params.get("search") or "").strip()
    if query:
        condition = (
            Q(full_name__icontains=query) | Q(username__icontains=query) | Q(email__icontains=query)
            | Q(registration_number__icontains=query)
            | Q(event_registrations__registration_number_normalized__icontains=query.upper())
        )
        qs = qs.filter(condition).distinct()
    status_filter = (params.get("status") or "").upper()
    if status_filter:
        qs = qs.filter(account_status=status_filter)
    university = params.get("university")
    if university:
        if str(university).isdigit():
            qs = qs.filter(university_id=int(university))
        else:
            qs = qs.filter(university__short_name__iexact=university)
    date_from = params.get("date_from")
    date_to = params.get("date_to")
    if date_from:
        qs = qs.filter(created_at__date__gte=date_from)
    if date_to:
        qs = qs.filter(created_at__date__lte=date_to)
    sort = params.get("sort") or "-created_at"
    sort_map = {
        "name": "full_name", "-name": "-full_name",
        "created_at": "created_at", "-created_at": "-created_at",
        "username": "username", "-username": "-username",
        "email": "email", "-email": "-email",
        "status": "account_status", "-status": "-account_status",
    }
    qs = qs.order_by(sort_map.get(sort, "-created_at"), "pk")

    page_size = _int_param(params, "page_size", 20, 1, 100)
    page = _int_param(params, "page", 1, 1, 100000)
    count = qs.count()
    start = (page - 1) * page_size
    items = qs[start:start + page_size]

    admin_ids = set(User.objects.filter(admin_q).values_list("pk", flat=True))
    summary = {
        "all": User.objects.count(),
        "administrators": len(admin_ids),
        "competitors": User.objects.filter(account_category=User.AccountCategory.COMPETITOR).exclude(pk__in=admin_ids).count(),
        "guests": User.objects.filter(account_category=User.AccountCategory.GUEST).exclude(pk__in=admin_ids).count(),
        "suspended": User.objects.filter(account_status=User.AccountStatus.SUSPENDED).count(),
    }
    return {
        "results": [_user_row(user) for user in items],
        "count": count, "page": page, "page_size": page_size,
        "pages": max(1, (count + page_size - 1) // page_size),
        "summary": summary,
    }


def _registration_row(reg: Registration) -> dict:
    return {
        "id": reg.pk,
        "registration_number": reg.registration_number,
        "audience": reg.audience,
        "status": reg.status,
        "status_label": reg.get_status_display(),
        "university": _university_payload(reg.university),
        "submitted_at": _iso(reg.submitted_at),
        "review_deadline_at": _iso(reg.review_deadline_at),
        "verification_status": reg.verification_status,
        "verified_at": _iso(reg.verified_at),
        "decision": reg.decision,
        "decision_reason": reg.decision_reason,
        "decided_at": _iso(reg.decided_at),
        "decided_by": (
            {"id": reg.decided_by_id, "username": reg.decided_by.username, "full_name": reg.decided_by.full_name}
            if reg.decided_by_id and reg.decided_by else None
        ),
        "extension_count": reg.extension_count,
        "extension_reason": reg.extension_reason,
        "cancelled_at": _iso(reg.cancelled_at),
        "cancellation_reason": reg.cancellation_reason,
        "documents": [
            {
                "type": "college_id",
                "original_name": reg.college_id_original_name,
                "content_type": reg.college_id_content_type,
                "size": reg.college_id_size,
                "uploaded_at": _iso(reg.college_id_uploaded_at),
                "available": bool(reg.college_id_document),
                "url": f"/api/v1/admin/registrations/{reg.pk}/document/",
            }
        ] if reg.college_id_document or reg.college_id_original_name else [],
    }


def admin_user_detail(actor, user_id: int) -> dict:
    _require(actor, PermissionCode.PARTICIPANT_MANAGE)
    user = User.objects.select_related("university").filter(pk=user_id).first()
    if user is None:
        raise ApiError("NOT_FOUND", "User not found.", 404)
    registrations = list(
        Registration.objects.filter(user=user)
        .select_related("university", "event", "decided_by")
        .order_by("-submitted_at", "-id")
    )
    reg_payloads = []
    for reg in registrations:
        row = _registration_row(reg)
        row["event"] = {"id": reg.event_id, "name": reg.event.name, "slug": reg.event.slug}
        row["verifications"] = [
            {
                "id": item.pk, "type": item.verification_type, "outcome": item.outcome,
                "notes": item.notes, "verified_at": _iso(item.verified_at),
                "verifier": item.verifier.username if item.verifier_id and item.verifier else None,
            }
            for item in reg.verifications.select_related("verifier").all()
        ]
        row["transitions"] = [
            {
                "from_status": item.from_status, "to_status": item.to_status, "reason": item.reason,
                "created_at": _iso(item.created_at),
                "actor": item.actor.username if item.actor_id and item.actor else "System",
            }
            for item in reg.transitions.select_related("actor").all()
        ]
        reg_payloads.append(row)

    event = Event.objects.order_by("-id").first()
    competition = None
    if event and not user.is_administrator and user.account_category == User.AccountCategory.COMPETITOR:
        standings = scoring_services.leaderboard(event, public=False)
        row = next((item for item in standings if item.get("user_id") == user.pk), None)
        solves = list(
            Solve.objects.filter(event=event, user=user)
            .select_related("challenge__category")
            .order_by("-solved_at")
        )
        submissions_qs = Submission.objects.filter(event=event, user=user)
        competition = {
            "event": {"id": event.pk, "name": event.name},
            "competition_points": row["points"] if row else 0,
            "competition_rank": row["rank"] if row else None,
            "solves": row["solves"] if row else len(solves),
            "first_bloods": row["first_bloods"] if row else 0,
            "flags_submitted": submissions_qs.count(),
            "correct_submissions": submissions_qs.filter(result=Submission.Result.CORRECT).count(),
            "progression": progression_services.progression_payload(event.pk, user.pk),
            "recent_solves": [
                {
                    "challenge_id": solve.challenge_id, "challenge_title": solve.challenge.title,
                    "category": solve.challenge.category.name, "category_slug": solve.challenge.category.slug, "points": solve.awarded_points,
                    "is_first_blood": solve.is_first_blood, "solved_at": _iso(solve.solved_at),
                    "time_spent_seconds": solve.time_spent_seconds,
                }
                for solve in solves[:15]
            ],
        }

    tickets = Ticket.objects.filter(user=user).select_related(
        "event", "registration", "registration__university", "user", "user__university"
    ).order_by("-issued_at", "-id")
    attendance = [
        {
            **ticket_services.staff_ticket_payload(ticket),
            "registration_id": ticket.registration_id,
        }
        for ticket in tickets
    ]
    certificates = Certificate.objects.filter(user=user).select_related("event").order_by("-issued_at")
    cert_payloads = []
    for cert in certificates:
        item = cert_services.certificate_payload(cert)
        item.update({
            "status": cert.status,
            "revoked_at": _iso(cert.revoked_at),
            "verification_status": "VALID" if cert.status == Certificate.Status.ISSUED else "REVOKED",
        })
        cert_payloads.append(item)
    eligibility_rows = []
    if event:
        for reg in registrations:
            if reg.event_id != event.pk:
                continue
            evaluation = cert_services.evaluate_eligibility(user, reg)
            eligibility_rows.append({
                "registration_id": reg.pk,
                "eligible": evaluation["eligible"],
                "reason": evaluation["reason"],
                "certificates": evaluation["certificates"],
            })

    audit_activity = [
        {
            "id": entry.pk, "action_code": entry.action_code, "target_type": entry.target_type,
            "target_id": entry.target_id, "reason": entry.reason, "outcome": entry.outcome,
            "created_at": _iso(entry.created_at),
            "actor": entry.actor.username if entry.actor_id and entry.actor else None,
        }
        for entry in AuditLog.objects.select_related("actor").filter(
            Q(actor=user) | Q(target_type="user", target_id=str(user.pk))
        ).order_by("-created_at")[:20]
    ]

    return {
        "user": _user_row(user),
        "registrations": reg_payloads,
        "competition": competition,
        "attendance": attendance,
        "certificates": {
            "issued": cert_payloads,
            "eligibility": eligibility_rows,
        },
        "account": {
            "roles": [
                {
                    "id": item.pk, "role": item.role, "granted_at": _iso(item.granted_at),
                    "granted_by": item.granted_by.username if item.granted_by_id and item.granted_by else None,
                    "reason": item.reason,
                }
                for item in RoleAssignment.objects.select_related("granted_by").filter(user=user, revoked_at__isnull=True)
            ],
            "permission_grants": [
                {
                    "id": item.pk, "permission_code": item.permission_code, "granted_at": _iso(item.granted_at),
                    "reason": item.reason,
                }
                for item in PermissionGrant.objects.filter(user=user, revoked_at__isnull=True)
            ],
            "must_change_password": user.must_change_password,
            "mfa_enabled": user.has_confirmed_mfa,
        },
        "activity": audit_activity,
    }


@transaction.atomic
def update_admin_user(actor, user_id: int, data: dict, request=None) -> User:
    _require(actor, PermissionCode.PARTICIPANT_MANAGE)
    user = User.objects.select_for_update().select_related("university").filter(pk=user_id).first()
    if user is None:
        raise ApiError("NOT_FOUND", "User not found.", 404)
    if user.is_anonymized:
        raise ApiError("ACCOUNT_DELETED", "Deleted accounts cannot be changed.", 409)
    errors = {}
    before = {
        "full_name": user.full_name, "phone_number": user.phone_number,
        "university_id": user.university_id,
    }
    if "full_name" in data:
        value = " ".join(str(data.get("full_name") or "").split())
        if not value:
            errors.setdefault("full_name", []).append("Enter the full name.")
        else:
            user.full_name = value[:150]
    if "phone_number" in data:
        user.phone_number = str(data.get("phone_number") or "").strip()[:32]
    if "university_id" in data:
        from apps.universities.models import University
        value = data.get("university_id")
        requested_university_id = None
        if value not in (None, ""):
            requested_university_id = int(value) if str(value).isdigit() else None
            if requested_university_id is None or not University.objects.filter(pk=requested_university_id).exists():
                errors.setdefault("university_id", []).append("Unknown university.")
        if not errors.get("university_id") and requested_university_id != user.university_id:
            errors.setdefault("university_id", []).append("University cannot be changed after registration.")
    if errors:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": errors})
    user.save()
    audit.record(
        actor=actor, action_code="admin.user_updated", target_type="user", target_id=user.pk,
        request=request, before=before,
        after={"full_name": user.full_name, "phone_number": user.phone_number, "university_id": user.university_id},
    )
    return user


@transaction.atomic
def create_administrator(actor, data: dict, request=None) -> User:
    _require(actor, PermissionCode.ADMIN_MANAGE)
    from django.contrib.auth.password_validation import validate_password
    from django.core.exceptions import ValidationError as DjangoValidationError

    errors = {}
    full_name = " ".join(str((data or {}).get("full_name") or "").split())
    if not full_name:
        errors.setdefault("full_name", []).append("Enter the full name.")
    raw_username = str((data or {}).get("username") or "").strip()
    from apps.accounts import usernames

    normalized_username = usernames.normalize_username(raw_username)
    username_validation_errors = usernames.username_errors(normalized_username)
    if username_validation_errors:
        errors.setdefault("username", []).append(username_validation_errors[0])
    email = str((data or {}).get("email") or "").strip().lower()
    if not email:
        errors.setdefault("email", []).append("Enter an email address.")
    password = str((data or {}).get("password") or "")
    if not password:
        errors.setdefault("password", []).append("Enter a password.")
    role = str((data or {}).get("role") or "").strip()
    from apps.accounts.roles import ROLE_BUNDLES as _ROLE_BUNDLES

    if role not in _ROLE_BUNDLES:
        errors.setdefault("role", []).append("Select a valid administrator role.")
    if role == "Super Administrator":
        errors.setdefault("role", []).append("The Super Administrator account cannot be created here.")

    if full_name and User.objects.filter(full_name__iexact=full_name).exists() and False:
        pass
    if normalized_username and User.objects.filter(username__iexact=normalized_username).exists():
        errors.setdefault("username", []).append("This username is already taken.")
    if email and User.objects.filter(email__iexact=email).exists():
        errors.setdefault("email", []).append("This email address is already registered.")

    if password and not errors.get("password"):
        candidate = User(
            username=normalized_username or "pending",
            email=email or "pending@example.ac.tz",
            full_name=full_name or "Administrator",
            account_category=User.AccountCategory.ADMINISTRATOR,
        )
        try:
            validate_password(password, user=candidate)
        except DjangoValidationError as exc:
            errors.setdefault("password", []).extend(exc.messages)

    if errors:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": errors})

    user = User(
        username=normalized_username,
        email=email,
        full_name=full_name,
        account_category=User.AccountCategory.ADMINISTRATOR,
        account_status=User.AccountStatus.ACTIVE,
        is_active=True,
        is_staff=True,
        is_superuser=False,
        must_change_password=False,
    )
    user.set_password(password)
    user.save()
    from apps.accounts.roles import RoleName

    RoleAssignment.objects.create(
        user=user,
        role=role,
        granted_by=actor,
        reason="Administrator account created from the administration dashboard",
    )
    user.clear_permission_cache()
    audit.record(
        actor=actor,
        action_code="admin.administrator_created",
        target_type="user",
        target_id=user.pk,
        request=request,
        after={"username": user.username, "email": user.email, "role": role},
    )
    return user


def _revoke_user_sessions(user: User) -> int:
    removed = 0
    for session in Session.objects.filter(expire_date__gte=timezone.now()):
        data = session.get_decoded()
        if str(data.get("_auth_user_id")) == str(user.pk):
            session.delete()
            removed += 1
    return removed


@transaction.atomic
def set_admin_user_status(actor, user_id: int, status_value: str, *, reason: str = "", request=None) -> User:
    _require(actor, PermissionCode.PARTICIPANT_MANAGE)
    status_value = (status_value or "").upper()
    if status_value not in (User.AccountStatus.ACTIVE, User.AccountStatus.SUSPENDED, User.AccountStatus.DEACTIVATED):
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"status": ["Unknown account status."]}})
    user = User.objects.select_for_update().filter(pk=user_id).first()
    if user is None:
        raise ApiError("NOT_FOUND", "User not found.", 404)
    if user.is_anonymized:
        raise ApiError("ACCOUNT_DELETED", "Deleted accounts cannot be changed.", 409)
    if user.pk == actor.pk and status_value != User.AccountStatus.ACTIVE:
        raise ApiError("SELF_ACTION_FORBIDDEN", "You cannot suspend or deactivate your own account.", 403)
    if RoleAssignment.objects.filter(user=user, role="Super Administrator", revoked_at__isnull=True).exists():
        raise ApiError("FORBIDDEN", "The Super Administrator account cannot be deactivated or suspended.", 403)
    if RoleAssignment.objects.filter(user=user, role="Super Administrator", revoked_at__isnull=True).exists():
        if not RoleAssignment.objects.filter(user=actor, role="Super Administrator", revoked_at__isnull=True).exists():
            raise ApiError("FORBIDDEN", "Only a Super Administrator can change another Super Administrator account.", 403)
    before = {"account_status": user.account_status, "is_active": user.is_active}
    user.account_status = status_value
    user.is_active = status_value == User.AccountStatus.ACTIVE
    user.save(update_fields=["account_status", "is_active"])
    revoked = 0
    if status_value != User.AccountStatus.ACTIVE:
        user.clear_permission_cache()
        revoked = _revoke_user_sessions(user)
    audit.record(
        actor=actor,
        action_code={"SUSPENDED": "admin.user_suspended", "DEACTIVATED": "admin.user_deactivated", "ACTIVE": "admin.user_reactivated"}[status_value],
        target_type="user", target_id=user.pk, request=request, reason=reason[:255],
        before=before, after={"account_status": user.account_status, "is_active": user.is_active, "sessions_revoked": revoked},
    )
    from apps.accounts.emails import send_security_email

    if status_value == User.AccountStatus.ACTIVE:
        subject = "Your KIUT Cyber Competition account was reactivated"
        body = "Your account was reactivated. You can sign in again."
    else:
        subject = "Your KIUT Cyber Competition account was restricted"
        body = (
            f"Your account status changed to {status_value.lower()} and all sessions were signed out. "
            "Contact the competition organisers if you need help."
        )
    send_security_email(
        to_email=user.email,
        subject=subject,
        message=f"Hello {user.full_name or user.username},\n\n{body}\n\nKIUT Cyber Competition",
    )
    return user


@transaction.atomic
def reset_admin_user_password(actor, user_id: int, *, request=None) -> dict:
    _require(actor, PermissionCode.PARTICIPANT_MANAGE)
    user = User.objects.select_for_update().filter(pk=user_id).first()
    if user is None:
        raise ApiError("NOT_FOUND", "User not found.", 404)
    if user.is_anonymized:
        raise ApiError("ACCOUNT_DELETED", "Deleted accounts cannot be changed.", 409)
    if RoleAssignment.objects.filter(user=user, role="Super Administrator", revoked_at__isnull=True).exists():
        if not RoleAssignment.objects.filter(user=actor, role="Super Administrator", revoked_at__isnull=True).exists():
            raise ApiError("FORBIDDEN", "Only a Super Administrator can reset another Super Administrator password.", 403)
    temporary_password = f"{secrets.token_urlsafe(12)}!Aa1"
    user.set_password(temporary_password)
    user.must_change_password = True
    user.save(update_fields=["password", "must_change_password"])
    revoked = _revoke_user_sessions(user)
    audit.record(
        actor=actor, action_code="admin.user_password_reset", target_type="user", target_id=user.pk,
        request=request, reason="Administrator-issued temporary password",
        after={"password_reset": True, "must_change_password": True, "sessions_revoked": revoked},
    )
    from apps.accounts.emails import send_security_email

    send_security_email(
        to_email=user.email,
        subject="Your KIUT Cyber Competition password was reset",
        message=(
            f"Hello {user.full_name or user.username},\n\n"
            "An administrator reset your password and all sessions were signed out. "
            "Sign in with the temporary password from the organisers and choose a new password.\n\n"
            "KIUT Cyber Competition"
        ),
    )
    return {"temporary_password": temporary_password, "sessions_revoked": revoked}


@transaction.atomic
def revoke_admin_user_sessions(actor, user_id: int, *, request=None) -> dict:
    _require(actor, PermissionCode.PARTICIPANT_MANAGE)
    user = User.objects.filter(pk=user_id).first()
    if user is None:
        raise ApiError("NOT_FOUND", "User not found.", 404)
    if user.pk == actor.pk:
        raise ApiError("SELF_ACTION_FORBIDDEN", "Use sign out to end your own session.", 403)
    removed = _revoke_user_sessions(user)
    audit.record(
        actor=actor, action_code="admin.user_sessions_revoked", target_type="user", target_id=user.pk,
        request=request, after={"sessions_revoked": removed},
    )
    return {"sessions_revoked": removed}


def _search_relevance(query: str, values) -> int:
    """Return 0 exact, 1 prefix, 2 substring for genuine matches."""
    needle = query.lower()
    cleaned = [str(value).lower() for value in values if value]
    if any(value == needle for value in cleaned):
        return 0
    if any(value.startswith(needle) for value in cleaned):
        return 1
    return 2


def _ranked_search(items, query: str, values_for, *, limit: int = 6):
    ranked = []
    seen = set()
    for item in items:
        values = values_for(item)
        if not any(query.lower() in str(value or "").lower() for value in values):
            continue
        key = getattr(item, "pk", None)
        if key in seen:
            continue
        seen.add(key)
        ranked.append((_search_relevance(query, values), item))
    ranked.sort(key=lambda pair: pair[0])
    return [item for _rank, item in ranked[:limit]]


def admin_search(actor, query: str) -> dict:
    query = (query or "").strip()
    empty = {"query": query, "groups": [], "total": 0}
    if len(query) < 2:
        return empty
    groups = []

    if actor.has_permission(PermissionCode.PARTICIPANT_MANAGE):
        users_qs = User.objects.filter(
            Q(full_name__icontains=query) | Q(username__icontains=query) | Q(email__icontains=query)
            | Q(registration_number__icontains=query)
            | Q(event_registrations__registration_number_normalized__icontains=query.upper())
        ).distinct().select_related("university")
        users = _ranked_search(
            users_qs,
            query,
            lambda user: [user.full_name, user.username, user.email, user.registration_number],
        )
        results = [
            {
                "id": user.pk, "title": user.full_name, "subtitle": f"@{user.username} · {user.email}",
                "meta": user.account_category, "url": f"/admin/users/{user.pk}",
            }
            for user in users
        ]
        if results:
            groups.append({"key": "users", "label": "Users", "results": results})

    if _has_any(actor, PermissionCode.REGISTRATION_REVIEW, PermissionCode.REGISTRATION_DECIDE, PermissionCode.PARTICIPANT_MANAGE):
        reg_qs = Registration.objects.filter(
            Q(registration_number_normalized__icontains=query.upper())
            | Q(user__full_name__icontains=query) | Q(user__username__icontains=query) | Q(user__email__icontains=query)
        )
        if query.isdigit():
            reg_qs = reg_qs | Registration.objects.filter(pk=int(query))
        regs = _ranked_search(
            reg_qs.distinct().select_related("user", "university"),
            query,
            lambda reg: [
                reg.registration_number,
                reg.user.full_name,
                reg.user.username,
                reg.user.email,
                str(reg.pk) if query.isdigit() else "",
            ],
        )
        results = [
            {
                "id": reg.pk, "title": f"Application #{reg.pk} · {reg.user.full_name}",
                "subtitle": f"{reg.registration_number or 'No number'} · {reg.get_status_display()} · {reg.university.short_name}",
                "meta": reg.status, "url": f"/admin/registrations/{reg.pk}",
            }
            for reg in regs
        ]
        if results:
            groups.append({"key": "applications", "label": "Applications & Registrations", "results": results})

    if _has_any(actor, PermissionCode.CHALLENGE_MANAGE, PermissionCode.SUBMISSION_MONITOR):
        challenge_qs = Challenge.objects.filter(
            Q(title__icontains=query) | Q(slug__icontains=query)
            | Q(category__name__icontains=query) | Q(category__slug__icontains=query)
        ).select_related("category")
        challenges = _ranked_search(
            challenge_qs,
            query,
            lambda item: [item.title, item.slug, item.category.name, item.category.slug],
        )
        results = [
            {
                "id": item.pk, "title": item.title,
                "subtitle": f"{item.category.name} · {item.get_difficulty_display()} · {item.get_state_display()}",
                "meta": "challenge", "url": f"/admin/challenges/{item.pk}",
            }
            for item in challenges
        ]
        if results:
            groups.append({"key": "challenges", "label": "Challenges", "results": results})

    if _has_any(actor, PermissionCode.TICKET_MANAGE, PermissionCode.CHECKIN_PERFORM):
        ticket_qs = Ticket.objects.filter(
            Q(user__full_name__icontains=query) | Q(user__username__icontains=query)
            | Q(user__email__icontains=query) | Q(registration__registration_number_normalized__icontains=query.upper())
        )
        if query.upper().startswith("TKT-") and query[4:].isdigit():
            ticket_qs = ticket_qs | Ticket.objects.filter(pk=int(query[4:]))
        elif query.isdigit():
            ticket_qs = ticket_qs | Ticket.objects.filter(pk=int(query))
        tickets = _ranked_search(
            ticket_qs.distinct().select_related("user"),
            query,
            lambda ticket: [
                ticket_services.ticket_reference(ticket),
                ticket.user.full_name,
                ticket.user.username,
                ticket.user.email,
            ],
        )
        results = [
            {
                "id": ticket.pk, "title": f"{ticket_services.ticket_reference(ticket)} · {ticket.user.full_name}",
                "subtitle": f"{ticket.get_status_display()} · {ticket.user.username}",
                "meta": "ticket", "url": "/admin/tickets?q=" + ticket_services.ticket_reference(ticket),
            }
            for ticket in tickets
        ]
        if results:
            groups.append({"key": "tickets", "label": "Tickets", "results": results})

    if actor.has_permission(PermissionCode.CERTIFICATE_MANAGE):
        cert_qs = Certificate.objects.filter(
            Q(reference__icontains=query) | Q(participant_name__icontains=query) | Q(user__username__icontains=query)
        )
        if query.isdigit():
            cert_qs = cert_qs | Certificate.objects.filter(pk=int(query))
        certs = _ranked_search(
            cert_qs.distinct().select_related("user"),
            query,
            lambda cert: [cert.reference, cert.participant_name, cert.user.username if cert.user_id else ""],
        )
        results = [
            {
                "id": cert.pk, "title": f"{cert.reference} · {cert.participant_name}",
                "subtitle": f"{cert.title} · {cert.get_status_display()}",
                "meta": "certificate", "url": "/admin/certificates?q=" + cert.reference,
            }
            for cert in certs
        ]
        if results:
            groups.append({"key": "certificates", "label": "Certificates", "results": results})

    if _has_any(actor, PermissionCode.ANNOUNCEMENT_PUBLISH, PermissionCode.EVENT_CONFIGURE):
        ann_qs = Announcement.objects.filter(Q(title__icontains=query) | Q(body__icontains=query))
        announcements = _ranked_search(ann_qs, query, lambda item: [item.title, item.body])
        results = [
            {
                "id": item.pk, "title": item.title,
                "subtitle": f"{item.get_status_display()} · {item.get_priority_display()}",
                "meta": "announcement", "url": "/admin/announcements",
            }
            for item in announcements
        ]
        if results:
            groups.append({"key": "announcements", "label": "Announcements", "results": results})

    return {"query": query, "groups": groups, "total": sum(len(g["results"]) for g in groups)}


def _certificate_brief(cert: Certificate) -> dict:
    payload = cert_services.certificate_payload(cert)
    payload.update({
        "status": cert.status,
        "revoked_at": _iso(cert.revoked_at),
        "verification_status": "VALID" if cert.status == Certificate.Status.ISSUED else "REVOKED",
    })
    return payload


def admin_certificates_payload(actor, params) -> dict:
    _require(actor, PermissionCode.CERTIFICATE_MANAGE)
    event = _event_for(params)
    if event is None:
        return {"event": None, "summary": {}, "results": [], "count": 0, "page": 1, "page_size": 20, "pages": 1}
    all_certs = list(Certificate.objects.filter(event=event).select_related("event").order_by("-issued_at", "-id"))
    certs_by_user: dict[int, list[Certificate]] = {}
    for cert in all_certs:
        certs_by_user.setdefault(cert.user_id, []).append(cert)

    query = (params.get("q") or "").strip()
    filter_key = (params.get("filter") or "all").lower()
    audience = (params.get("audience") or "").upper()
    rows = []
    regs = (
        Registration.objects.filter(event=event, status=RegistrationStatus.APPROVED)
        .select_related("user", "university", "event")
        .order_by("user__full_name", "id")
    )
    for reg in regs:
        if reg.user.is_administrator:
            continue
        if audience in ("COMPETITOR", "GUEST") and reg.audience != audience:
            continue
        if query:
            haystack = f"{reg.user.full_name} {reg.user.username} {reg.registration_number} {reg.university.short_name}".lower()
            if query.lower() not in haystack:
                continue
        eligibility = cert_services.evaluate_eligibility(reg.user, reg)
        issued = certs_by_user.get(reg.user_id, [])
        expected_specs = eligibility["certificates"] if eligibility["eligible"] else []
        issued_by_type = {cert.certificate_type: cert for cert in issued}
        pending_specs = [spec for spec in expected_specs if spec["certificate_type"] not in issued_by_type]
        row = {
            "registration_id": reg.pk,
            "user_id": reg.user_id,
            "full_name": reg.user.full_name,
            "username": reg.user.username,
            "email": reg.user.email,
            "avatar_url": avatar_url_for(reg.user),
            "avatar_variant": avatar_variant_for(reg.user),
            "university": _university_payload(reg.university),
            "account_type": reg.audience,
            "is_winner": any(spec["certificate_type"] == Certificate.CertificateType.WINNER for spec in expected_specs),
            "eligible": eligibility["eligible"],
            "reason": eligibility["reason"],
            "expected_certificates": expected_specs,
            "pending_certificates": pending_specs,
            "certificates": [_certificate_brief(cert) for cert in issued],
            "has_issued": any(cert.status == Certificate.Status.ISSUED for cert in issued),
            "has_revoked": any(cert.status == Certificate.Status.REVOKED for cert in issued),
            "has_pending": bool(pending_specs),
        }
        rows.append(row)

    if filter_key in ("eligible", "pending", "without"):
        rows = [row for row in rows if row["eligible"] and row["has_pending"]]
    elif filter_key == "issued":
        rows = [row for row in rows if row["has_issued"]]
    elif filter_key == "winners":
        rows = [row for row in rows if row["is_winner"]]
    elif filter_key == "revoked":
        rows = [row for row in rows if row["has_revoked"]]
    elif filter_key == "competitors":
        rows = [row for row in rows if row["account_type"] == Registration.Audience.COMPETITOR]
    elif filter_key == "guests":
        rows = [row for row in rows if row["account_type"] == Registration.Audience.GUEST]
    elif filter_key == "not_eligible":
        rows = [row for row in rows if not row["eligible"]]

    summary = {
        "eligible_recipients": sum(1 for row in rows if row["eligible"]) if filter_key in ("all", "eligible", "pending", "without") else None,
        "issued": sum(1 for cert in all_certs if cert.status == Certificate.Status.ISSUED),
        "revoked": sum(1 for cert in all_certs if cert.status == Certificate.Status.REVOKED),
        "by_type": {},
    }
    for cert in all_certs:
        if cert.status == Certificate.Status.ISSUED:
            summary["by_type"][cert.certificate_type] = summary["by_type"].get(cert.certificate_type, 0) + 1
    # Compute global eligible/pending counts independent of filters.
    summary["eligible_recipients"] = 0
    summary["eligible_without"] = 0
    summary["pending_issuance"] = 0
    for reg in Registration.objects.filter(event=event, status=RegistrationStatus.APPROVED).select_related("user", "event"):
        if reg.user.is_administrator or reg.user.account_status != User.AccountStatus.ACTIVE:
            continue
        evaluation = cert_services.evaluate_eligibility(reg.user, reg)
        if not evaluation["eligible"]:
            continue
        summary["eligible_recipients"] += 1
        issued_types = {cert.certificate_type for cert in certs_by_user.get(reg.user_id, [])}
        missing = [spec for spec in evaluation["certificates"] if spec["certificate_type"] not in issued_types]
        if missing:
            summary["eligible_without"] += 1
            summary["pending_issuance"] += len(missing)

    page_size = _int_param(params, "page_size", 20, 1, 100)
    page = _int_param(params, "page", 1, 1, 100000)
    count = len(rows)
    start = (page - 1) * page_size
    return {
        "event": {"id": event.pk, "name": event.name, "slug": event.slug, "state": event.state},
        "summary": summary,
        "results": rows[start:start + page_size],
        "count": count, "page": page, "page_size": page_size,
        "pages": max(1, (count + page_size - 1) // page_size),
    }


@transaction.atomic
def issue_admin_certificates(actor, registration_ids, request=None) -> dict:
    _require(actor, PermissionCode.CERTIFICATE_MANAGE)
    if not isinstance(registration_ids, (list, tuple)) or not registration_ids:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"registration_ids": ["Select at least one recipient."]}})
    issued_payloads = []
    skipped = []
    errors = []
    ids = []
    for value in registration_ids:
        try:
            ids.append(int(value))
        except (TypeError, ValueError):
            errors.append({"registration_id": value, "error": "Invalid recipient id."})
    regs = Registration.objects.select_related("event", "user", "university").filter(pk__in=ids)
    found = {reg.pk: reg for reg in regs}
    for reg_id in ids:
        reg = found.get(reg_id)
        if reg is None:
            errors.append({"registration_id": reg_id, "error": "Recipient not found."})
            continue
        if reg.user.is_administrator:
            errors.append({"registration_id": reg_id, "error": "Administrators do not receive participant certificates."})
            continue
        try:
            issued, skipped_rows = cert_services.issue_eligible_certificate_specs(actor, reg, request=request)
        except ApiError as exc:
            errors.append({"registration_id": reg_id, "error": exc.message})
            continue
        for cert in issued:
            issued_payloads.append(_certificate_brief(cert))
        for row in skipped_rows:
            skipped.append({"registration_id": reg_id, **row})
    return {"issued": issued_payloads, "issued_count": len(issued_payloads), "skipped": skipped, "errors": errors}


def preview_admin_certificate(actor, data: dict) -> bytes:
    _require(actor, PermissionCode.CERTIFICATE_MANAGE)
    try:
        reg_id = int(data.get("registration_id"))
    except (TypeError, ValueError):
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"registration_id": ["Choose a recipient."]}})
    reg = Registration.objects.select_related("event", "user", "university").filter(pk=reg_id).first()
    if reg is None:
        raise ApiError("NOT_FOUND", "Recipient not found.", 404)
    eligibility = cert_services.evaluate_eligibility(reg.user, reg)
    if not eligibility["eligible"]:
        raise ApiError("NOT_ELIGIBLE", eligibility["reason"], 409)
    requested_type = (data.get("certificate_type") or "").upper()
    spec = None
    if requested_type:
        spec = next((item for item in eligibility["certificates"] if item["certificate_type"] == requested_type), None)
    if spec is None:
        spec = eligibility["certificates"][0]
    return cert_services.preview_certificate_pdf(reg, spec)


@transaction.atomic
def revoke_admin_certificate(actor, certificate_id: int, *, reason: str, request=None) -> dict:
    _require(actor, PermissionCode.CERTIFICATE_MANAGE)
    cert = cert_services.revoke_certificate(actor, certificate_id, reason=reason, request=request)
    cert = Certificate.objects.select_related("event").get(pk=cert.pk)
    return _certificate_brief(cert)


# ---------------------------------------------------------------------------
# Reports & exports
# ---------------------------------------------------------------------------

REPORT_DEFINITIONS = {
    "users": {"label": "User registrations", "permissions": ("participant.manage",)},
    "competitors": {"label": "Competitor registrations", "permissions": ("participant.manage",)},
    "guests": {"label": "Guest registrations", "permissions": ("participant.manage",)},
    "universities": {"label": "University participation", "permissions": ("university.manage", "participant.manage")},
    "applications": {"label": "Application decisions", "permissions": ("registration.review", "registration.decide", "participant.manage")},
    "challenges": {"label": "Challenge performance", "permissions": ("challenge.manage", "submission.monitor")},
    "submissions": {"label": "Challenge submissions", "permissions": ("submission.monitor", "challenge.manage")},
    "leaderboard": {"label": "Leaderboard results", "permissions": ("leaderboard.manage", "scoring.adjust", "submission.monitor")},
    "tickets": {"label": "Ticket issuance", "permissions": ("ticket.manage", "checkin.perform")},
    "attendance": {"label": "Attendance and check-ins", "permissions": ("checkin.perform", "ticket.manage")},
    "certificates": {"label": "Certificate issuance", "permissions": ("certificate.manage",)},
    "audit": {"label": "Administrative activities", "permissions": ("audit.read", "admin.manage")},
}


def reports_catalog(actor) -> dict:
    return {
        "results": [
            {
                "key": key,
                "label": definition["label"],
                "allowed": _has_any(actor, *definition["permissions"]),
                "formats": ["csv", "pdf"],
            }
            for key, definition in REPORT_DEFINITIONS.items()
        ]
    }


def _report_rows(actor, report_type: str, params) -> tuple[list[str], list[list]]:
    event = _event_for(params)
    scope = {"event": event} if event else {}
    if report_type == "users":
        headers = ["ID", "Full name", "Username", "Email", "Phone", "University", "Category", "Status", "Created at"]
        rows = [
            [u.pk, u.full_name, u.username, u.email, u.phone_number, u.university.short_name if u.university else "", u.account_category, u.account_status, u.created_at.isoformat()]
            for u in User.objects.select_related("university").order_by("id")[:5000]
        ]
        return headers, rows
    if report_type in ("competitors", "guests"):
        target = User.AccountCategory.COMPETITOR if report_type == "competitors" else User.AccountCategory.GUEST
        headers = ["ID", "Full name", "Username", "Email", "University", "Registration number", "Status", "Created at"]
        rows = [
            [u.pk, u.full_name, u.username, u.email, u.university.short_name if u.university else "", u.registration_number, u.account_status, u.created_at.isoformat()]
            for u in User.objects.filter(account_category=target).select_related("university").order_by("id")[:5000]
        ]
        return headers, rows
    if report_type == "universities":
        from apps.universities.models import University
        headers = ["University", "Short name", "Type", "Active", "Approved competitors", "Approved guests", "Total registrations"]
        rows = []
        for uni in University.objects.order_by("name"):
            regs = Registration.objects.filter(university=uni, **scope)
            rows.append([
                uni.name, uni.short_name, uni.university_type, uni.active,
                regs.filter(status=RegistrationStatus.APPROVED, audience=Registration.Audience.COMPETITOR).count(),
                regs.filter(status=RegistrationStatus.APPROVED, audience=Registration.Audience.GUEST).count(),
                regs.count(),
            ])
        return headers, rows
    if report_type == "applications":
        headers = ["ID", "Applicant", "Username", "Registration number", "University", "Audience", "Status", "Decision", "Decision reason", "Submitted", "Decided at"]
        rows = [
            [r.pk, r.user.full_name, r.user.username, r.registration_number, r.university.short_name, r.audience, r.status, r.decision or "", r.decision_reason, r.submitted_at.isoformat(), _iso(r.decided_at) or ""]
            for r in Registration.objects.filter(**scope).select_related("user", "university").order_by("-submitted_at")[:5000]
        ]
        return headers, rows
    if report_type == "challenges":
        headers = ["ID", "Title", "Category", "Difficulty", "State", "Points", "Solvers", "Attempts", "First Blood", "Created at"]
        rows = [
            [c.pk, c.title, c.category, c.difficulty, c.state, c.fixed_points if c.points_mode == "FIXED" else c.initial_points, c.solve_count, Submission.objects.filter(challenge=c).count(), c.first_blood_user.username if c.first_blood_user_id and c.first_blood_user else "", c.created_at.isoformat()]
            for c in Challenge.objects.filter(**scope).select_related("first_blood_user").order_by("order", "id")[:5000]
        ]
        return headers, rows
    if report_type == "submissions":
        headers = ["ID", "Participant", "Username", "Challenge", "Result", "Points", "First Blood", "Submitted at"]
        solves = {s.challenge_id: s for s in Solve.objects.filter(**scope)}
        rows = []
        for s in Submission.objects.filter(**scope).select_related("user", "challenge").order_by("-created_at")[:5000]:
            solve = solves.get((s.challenge_id, s.user_id)) if False else None
            rows.append([s.pk, s.user.full_name, s.user.username, s.challenge.title, s.result, s.points_awarded, "", s.created_at.isoformat()])
        # Mark correct submissions that are first blood via Solve table lookup by challenge/user.
        first_bloods = {(s.challenge_id, s.user_id): s.is_first_blood for s in Solve.objects.filter(event=event) if event} if event else {}
        for row in rows:
            pass
        if event:
            for row, s in zip(rows, Submission.objects.filter(event=event).select_related("user", "challenge").order_by("-created_at")[:5000]):
                row[6] = "Yes" if first_bloods.get((s.challenge_id, s.user_id)) else ""
        return headers, rows
    if report_type == "leaderboard":
        headers = ["Rank", "Full name", "Username", "University", "Points", "Solves", "First Bloods", "Opted out"]
        rows = []
        if event:
            for row in scoring_services.leaderboard(event, public=False):
                rows.append([row["rank"], row["full_name"], row["username"], row["university"]["short_name"] if row.get("university") else "", row["points"], row["solves"], row["first_bloods"], row.get("public_listing_opt_out", False)])
        return headers, rows
    if report_type == "tickets":
        headers = ["Ticket", "Holder", "Username", "University", "Audience", "Status", "Issued at", "Checked in at"]
        rows = [
            [ticket_services.ticket_reference(t), t.user.full_name, t.user.username, t.registration.university.short_name if t.registration and t.registration.university else "", t.registration.audience if t.registration else "", t.status, t.issued_at.isoformat(), _iso(t.checked_in_at) or ""]
            for t in Ticket.objects.filter(**scope).select_related("user", "registration__university").order_by("-issued_at")[:5000]
        ]
        return headers, rows
    if report_type == "attendance":
        headers = ["Check-in ID", "Ticket", "Holder", "Username", "University", "Method", "Operator", "Checked in at", "Reversed at", "Reversal reason"]
        rows = []
        for c in CheckIn.objects.filter(**scope).select_related("ticket", "user", "registration__university", "operator", "reversed_by").order_by("-checked_in_at")[:5000]:
            rows.append([
                c.pk, ticket_services.ticket_reference(c.ticket), c.user.full_name, c.user.username,
                c.registration.university.short_name if c.registration and c.registration.university else "",
                c.method, (c.operator.full_name or c.operator.username) if c.operator_id and c.operator else "System",
                c.checked_in_at.isoformat(), _iso(c.reversed_at) or "", c.reversal_reason,
            ])
        return headers, rows
    if report_type == "certificates":
        headers = ["ID", "Reference", "Recipient", "Username", "University", "Type", "Title", "Status", "Issued at", "Revoked at"]
        rows = [
            [c.pk, c.reference, c.participant_name, c.user.username, c.university_short_name, c.certificate_type, c.title, c.status, c.issued_at.isoformat(), _iso(c.revoked_at) or ""]
            for c in Certificate.objects.filter(**scope).select_related("user").order_by("-issued_at")[:5000]
        ]
        return headers, rows
    if report_type == "audit":
        headers = ["ID", "Timestamp", "Actor", "Action", "Target type", "Target ID", "Outcome", "Reason"]
        rows = [
            [e.pk, e.created_at.isoformat(), e.actor.username if e.actor_id and e.actor else "System", e.action_code, e.target_type, e.target_id, e.outcome, e.reason]
            for e in AuditLog.objects.select_related("actor").order_by("-created_at")[:5000]
        ]
        return headers, rows
    raise ApiError("NOT_FOUND", "Report not found.", 404)


def _csv_bytes(headers: list[str], rows: list[list]) -> bytes:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(headers)
    for row in rows:
        writer.writerow(["" if value is None else value for value in row])
    return buffer.getvalue().encode("utf-8-sig")


def _pdf_bytes(title: str, headers: list[str], rows: list[list]) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=landscape(A4), leftMargin=22, rightMargin=22, topMargin=22, bottomMargin=22)
    styles = getSampleStyleSheet()
    story = [Paragraph(f"KIUT Digital Club — {title}", styles["Title"]), Spacer(1, 8)]
    story.append(Paragraph(f"Generated {timezone.now().strftime('%d %b %Y %H:%M %Z')} · All values from live platform data", styles["Normal"]))
    story.append(Spacer(1, 12))
    data = [[str(h) for h in headers]] + [[str("" if v is None else v)[:120] for v in row] for row in rows[:800]]
    table = Table(data, repeatRows=1)
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#064E3B")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 7),
        ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#CBD5E1")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F0FDF8")]),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]))
    story.append(table)
    if len(rows) > 800:
        story.append(Spacer(1, 8))
        story.append(Paragraph(f"Showing first 800 of {len(rows)} rows. Use CSV for the full dataset.", styles["Italic"]))
    doc.build(story)
    return buffer.getvalue()


def export_report(actor, report_type: str, fmt: str, params, *, request=None) -> tuple[bytes, str, str]:
    report_type = (report_type or "").lower()
    fmt = (fmt or "csv").lower()
    definition = REPORT_DEFINITIONS.get(report_type)
    if definition is None:
        raise ApiError("NOT_FOUND", "Report not found.", 404)
    if not _has_any(actor, *definition["permissions"]):
        raise ApiError("FORBIDDEN", "You do not have permission to export this report.", 403)
    if fmt not in ("csv", "pdf"):
        raise ApiError("VALIDATION_ERROR", "Unsupported export format.", 400)
    headers, rows = _report_rows(actor, report_type, params)
    audit.record(
        actor=actor,
        action_code="admin.report_exported",
        target_type="report",
        target_id=report_type,
        request=request,
        after={"report_type": report_type, "format": fmt, "row_count": len(rows)},
    )
    if fmt == "csv":
        return _csv_bytes(headers, rows), "text/csv; charset=utf-8", f"kiut-{report_type}-{timezone.now().strftime('%Y%m%d')}.csv"
    return _pdf_bytes(definition["label"], headers, rows), "application/pdf", f"kiut-{report_type}-{timezone.now().strftime('%Y%m%d')}.pdf"


# ---------------------------------------------------------------------------
# Competition settings overview
# ---------------------------------------------------------------------------

def settings_payload(actor, params=None) -> dict:
    _require(actor, PermissionCode.EVENT_CONFIGURE)
    event = _event_for(params)
    if event is None:
        return {"event": None}
    challenge_counts = {
        "total": Challenge.objects.filter(event=event).count(),
        "published": Challenge.objects.filter(event=event, state=Challenge.State.PUBLISHED).count(),
        "draft": Challenge.objects.filter(event=event, state=Challenge.State.DRAFT).count(),
        "archived": Challenge.objects.filter(event=event, state=Challenge.State.DISABLED).count(),
        "blocked": Challenge.objects.filter(event=event, state=Challenge.State.BLOCKED).count(),
    }
    return {
        "event": {
            "id": event.pk, "name": event.name, "slug": event.slug, "description": event.description,
            "rules_text": event.rules_text, "state": event.state, "state_label": event.get_state_display(),
            "timezone": event.timezone,
            "registration_opens_at": _iso(event.registration_opens_at),
            "registration_closes_at": _iso(event.registration_closes_at),
            "starts_at": _iso(event.starts_at), "ends_at": _iso(event.ends_at),
            "competitor_capacity": event.competitor_capacity, "guest_capacity": event.guest_capacity,
            "scoreboard_freeze_enabled": event.scoreboard_freeze_enabled,
            "first_blood_bonus_points": event.first_blood_bonus_points,
            "results_published_at": _iso(event.results_published_at),
            "registration_window_open": event.registration_window_open(),
            "registration_reason": event.registration_window_reason(),
            "leaderboard_public": not event.scoreboard_freeze_enabled or event.results_published_at is not None,
            "challenge_counts": challenge_counts,
            "challenge_availability": "Published challenges are available immediately. Event dates do not lock challenges.",
        }
    }
