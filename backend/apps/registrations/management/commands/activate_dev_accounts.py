"""Activate and approve existing development test accounts.

Restricted to explicit backend development mode. It never deletes users,
registrations, submissions or audit history.
"""

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import User, normalize_registration_number
from apps.audit import services as audit
from apps.events.models import Event
from apps.registrations import services as registration_services
from apps.registrations.models import Registration, RegistrationStatus
from apps.universities.models import University
from common.policy import development_mode


class Command(BaseCommand):
    help = (
        "In development mode only: activate participant accounts, mark email verified "
        "and approve/create registrations for the configured event. No records are deleted."
    )

    def add_arguments(self, parser):
        parser.add_argument("--event", default=None, help="Event slug (defaults to configured competition).")
        parser.add_argument("--username", action="append", default=None, help="Limit to specific usernames.")

    @transaction.atomic
    def handle(self, *args, **options):
        if not development_mode():
            raise CommandError(
                "activate_dev_accounts requires DEVELOPMENT_MODE=true (KIUT_DEVELOPMENT_MODE=true in development settings). "
                "It is refused in production and in test settings."
            )
        slug = options["event"] or getattr(registration_services, "CONFIGURED_COMPETITION_SLUG", None)
        from django.conf import settings

        slug = slug or getattr(settings, "CONFIGURED_COMPETITION_SLUG", "kiut-cyber-competition")
        event = Event.objects.filter(slug=slug).exclude(state=Event.State.ARCHIVED).first()
        if event is None:
            raise CommandError(f"Event '{slug}' was not found.")
        now = timezone.now()
        users = (
            User.objects.filter(account_category__in=[User.AccountCategory.COMPETITOR, User.AccountCategory.GUEST])
            .select_related("university")
            .order_by("id")
        )
        if options["username"]:
            users = users.filter(username__in=options["username"])
        default_university = University.objects.filter(active=True).order_by("id").first()
        activated = 0
        approved = 0
        created = 0
        for user in users:
            fields = []
            if not user.is_active:
                user.is_active = True
                fields.append("is_active")
            if user.account_status != User.AccountStatus.ACTIVE:
                user.account_status = User.AccountStatus.ACTIVE
                fields.append("account_status")
            if user.email_verified_at is None:
                user.email_verified_at = now
                fields.append("email_verified_at")
            if fields:
                user.save(update_fields=fields + ["updated_at"])
                activated += 1
            reg = (
                Registration.objects.filter(user=user, event=event)
                .order_by("-submitted_at", "-id")
                .first()
            )
            if reg is None:
                university = user.university or default_university
                if university is None:
                    self.stdout.write(self.style.WARNING(f"No university available for {user.username}; skipped registration."))
                    continue
                audience = (
                    Registration.Audience.GUEST
                    if user.account_category == User.AccountCategory.GUEST
                    else Registration.Audience.COMPETITOR
                )
                reg_no = (user.registration_number or "").strip()
                normalized = normalize_registration_number(reg_no)
                if normalized and Registration.objects.filter(
                    event=event,
                    university=university,
                    registration_number_normalized=normalized,
                ).exists():
                    reg_no, normalized = "", ""
                reg = Registration.objects.create(
                    event=event,
                    user=user,
                    university=university,
                    audience=audience,
                    status=RegistrationStatus.APPROVED,
                    registration_number=reg_no,
                    registration_number_normalized=normalized,
                    submitted_at=now,
                    reservation_created_at=now,
                    verification_status=Registration.VerificationStatus.VERIFIED,
                    verified_at=now,
                    decision=Registration.Decision.APPROVED,
                    decision_reason="Activated by development mode command.",
                    decided_at=now,
                )
                registration_services._record_transition(
                    reg, "", RegistrationStatus.APPROVED, None, "Development mode activation"
                )
                created += 1
            elif reg.status == RegistrationStatus.APPROVED and (
                reg.verification_status != Registration.VerificationStatus.VERIFIED
                or reg.decision != Registration.Decision.APPROVED
                or reg.verified_at is None
                or reg.decided_at is None
            ):
                reg.verification_status = Registration.VerificationStatus.VERIFIED
                reg.verified_at = reg.verified_at or now
                reg.decision = Registration.Decision.APPROVED
                reg.decided_at = reg.decided_at or now
                reg.decision_reason = reg.decision_reason or "Approved by development mode command."
                reg.save(
                    update_fields=[
                        "verification_status",
                        "verified_at",
                        "decision",
                        "decided_at",
                        "decision_reason",
                        "updated_at",
                    ]
                )
            elif reg.status != RegistrationStatus.APPROVED:
                old = reg.status
                reg.status = RegistrationStatus.APPROVED
                reg.verification_status = Registration.VerificationStatus.VERIFIED
                reg.verified_at = reg.verified_at or now
                reg.decision = Registration.Decision.APPROVED
                reg.decided_at = reg.decided_at or now
                reg.decision_reason = "Approved by development mode command."
                reg.save(
                    update_fields=[
                        "status",
                        "verification_status",
                        "verified_at",
                        "decision",
                        "decided_at",
                        "decision_reason",
                        "updated_at",
                    ]
                )
                registration_services._record_transition(
                    reg, old, RegistrationStatus.APPROVED, None, "Development mode activation"
                )
                approved += 1
            audit.record(
                actor=None,
                action_code="dev.account_activated",
                target_type="user",
                target_id=user.pk,
                event_id=event.pk,
                reason="Development mode test account activation",
                after={"username": user.username, "accepted_development_policy": True},
            )
        self.stdout.write(
            self.style.SUCCESS(
                f"Development accounts ready for {event.slug}: {activated} accounts activated, "
                f"{approved} registrations approved, {created} registrations created."
            )
        )
