from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone


class Certificate(models.Model):
    """An issued official certificate snapshot.

    Names, university, event details and verified winner position are copied at
    issuance so a later profile edit cannot silently change an issued certificate.
    """

    class Category(models.TextChoices):
        COMPETITOR = "COMPETITOR", "Competitor"
        GUEST = "GUEST", "Guest"

    class CertificateType(models.TextChoices):
        COMPETITOR_PARTICIPATION = "COMPETITOR_PARTICIPATION", "Certificate of Participation"
        WINNER = "WINNER", "Certificate of Achievement"
        GUEST_ATTENDANCE = "GUEST_ATTENDANCE", "Certificate of Appreciation"

    class Status(models.TextChoices):
        ISSUED = "ISSUED", "Issued"
        REVOKED = "REVOKED", "Revoked"

    event = models.ForeignKey("events.Event", on_delete=models.PROTECT, related_name="certificates")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="certificates")
    registration = models.ForeignKey(
        "registrations.Registration", on_delete=models.PROTECT, related_name="certificates"
    )
    reference = models.CharField(max_length=40, unique=True)
    certificate_type = models.CharField(
        max_length=32,
        choices=CertificateType.choices,
        default=CertificateType.COMPETITOR_PARTICIPATION,
    )
    title = models.CharField(max_length=120)
    category = models.CharField(max_length=16, choices=Category.choices)
    position = models.PositiveSmallIntegerField(null=True, blank=True)
    participant_name = models.CharField(max_length=150)
    university_name = models.CharField(max_length=150)
    university_short_name = models.CharField(max_length=30)
    event_name = models.CharField(max_length=150)
    event_date = models.CharField(max_length=80)
    wording = models.TextField()
    signatories = models.JSONField(default=list, blank=True)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.ISSUED)
    issued_at = models.DateTimeField(default=timezone.now)
    issued_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="issued_certificates"
    )
    revoked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-issued_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["event", "user", "certificate_type"],
                name="uniq_certificate_event_user_type",
            ),
            models.CheckConstraint(
                condition=Q(position__isnull=True) | Q(position__in=[1, 2, 3]),
                name="certificate_position_valid",
            ),
        ]
