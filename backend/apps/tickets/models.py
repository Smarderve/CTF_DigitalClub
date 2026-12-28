from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone


class Ticket(models.Model):
    class Status(models.TextChoices):
        ACTIVE = "ACTIVE", "Active"
        REVOKED = "REVOKED", "Revoked"
        CHECKED_IN = "CHECKED_IN", "Checked in"

    event = models.ForeignKey("events.Event", on_delete=models.PROTECT, related_name="tickets")
    registration = models.ForeignKey(
        "registrations.Registration", on_delete=models.PROTECT, related_name="tickets"
    )
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="tickets")
    token_hash = models.CharField(max_length=64, unique=True)
    token_nonce = models.CharField(max_length=64)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.ACTIVE)
    replacement_of = models.ForeignKey("self", null=True, blank=True, on_delete=models.SET_NULL, related_name="replacements")
    issued_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="issued_tickets"
    )
    issued_at = models.DateTimeField(default=timezone.now)
    revoked_at = models.DateTimeField(null=True, blank=True)
    checked_in_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-issued_at", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["registration"], condition=Q(status="ACTIVE"), name="uniq_active_ticket_registration"),
        ]


class CheckIn(models.Model):
    class Method(models.TextChoices):
        QR = "QR", "QR scan"
        MANUAL = "MANUAL", "Manual lookup"

    ticket = models.OneToOneField(Ticket, on_delete=models.PROTECT, related_name="check_in")
    event = models.ForeignKey("events.Event", on_delete=models.PROTECT, related_name="check_ins")
    registration = models.ForeignKey("registrations.Registration", on_delete=models.PROTECT, related_name="check_ins")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="check_ins")
    method = models.CharField(max_length=12, choices=Method.choices, default=Method.QR)
    operator = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="performed_check_ins"
    )
    checked_in_at = models.DateTimeField(default=timezone.now)
    notes = models.CharField(max_length=255, blank=True, default="")
    reversed_at = models.DateTimeField(null=True, blank=True)
    reversed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="reversed_check_ins"
    )
    reversal_reason = models.CharField(max_length=255, blank=True, default="")


class TicketCorrectionRequest(models.Model):
    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending second approval"
        APPROVED = "APPROVED", "Approved"
        REJECTED = "REJECTED", "Rejected"

    ticket = models.ForeignKey(Ticket, on_delete=models.PROTECT, related_name="correction_requests")
    event = models.ForeignKey("events.Event", on_delete=models.PROTECT, related_name="ticket_corrections")
    reason = models.CharField(max_length=500)
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="requested_ticket_corrections"
    )
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING)
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="approved_ticket_corrections"
    )
    approved_at = models.DateTimeField(null=True, blank=True)
    replacement_ticket = models.ForeignKey(
        Ticket, null=True, blank=True, on_delete=models.SET_NULL, related_name="replacement_for_corrections"
    )
    created_at = models.DateTimeField(auto_now_add=True)
