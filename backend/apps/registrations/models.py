from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone


class RegistrationStatus(models.TextChoices):
    SUBMITTED = "SUBMITTED", "Submitted"
    SLOT_RESERVED = "SLOT_RESERVED", "Slot reserved"
    UNDER_REVIEW = "UNDER_REVIEW", "Under review"
    APPROVED = "APPROVED", "Approved"
    REJECTED = "REJECTED", "Rejected"
    CANCELLED = "CANCELLED", "Cancelled"
    EXPIRED = "EXPIRED", "Expired"


HOLDING_STATUSES = (
    RegistrationStatus.SLOT_RESERVED,
    RegistrationStatus.UNDER_REVIEW,
    RegistrationStatus.APPROVED,
)
REVIEW_HOLDING_STATUSES = (
    RegistrationStatus.SLOT_RESERVED,
    RegistrationStatus.UNDER_REVIEW,
)
ACTIVE_APPLICATION_STATUSES = (
    RegistrationStatus.SUBMITTED,
    RegistrationStatus.SLOT_RESERVED,
    RegistrationStatus.UNDER_REVIEW,
    RegistrationStatus.APPROVED,
)


class Registration(models.Model):
    class Audience(models.TextChoices):
        COMPETITOR = "COMPETITOR", "Competitor"
        GUEST = "GUEST", "Guest"

    class VerificationStatus(models.TextChoices):
        UNVERIFIED = "UNVERIFIED", "Unverified"
        VERIFIED = "VERIFIED", "Verified"
        FAILED = "FAILED", "Verification failed"
        MORE_INFORMATION_REQUESTED = "MORE_INFORMATION_REQUESTED", "More information requested"

    class Decision(models.TextChoices):
        APPROVED = "APPROVED", "Approved"
        REJECTED = "REJECTED", "Rejected"

    event = models.ForeignKey(
        "events.Event",
        on_delete=models.PROTECT,
        related_name="registrations",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="event_registrations",
    )
    university = models.ForeignKey(
        "universities.University",
        on_delete=models.PROTECT,
        related_name="registrations",
    )
    audience = models.CharField(max_length=16, choices=Audience.choices)
    status = models.CharField(max_length=24, choices=RegistrationStatus.choices, default=RegistrationStatus.SUBMITTED)
    registration_number = models.CharField(max_length=64, blank=True, default="")
    registration_number_normalized = models.CharField(max_length=64, blank=True, default="")
    college_id_document = models.FileField(upload_to="private/college_ids/%Y/%m/", blank=True, default="")
    college_id_original_name = models.CharField(max_length=255, blank=True, default="")
    college_id_content_type = models.CharField(max_length=100, blank=True, default="")
    college_id_size = models.PositiveIntegerField(default=0)
    college_id_sha256 = models.CharField(max_length=64, blank=True, default="")
    college_id_uploaded_at = models.DateTimeField(null=True, blank=True)

    submitted_at = models.DateTimeField(default=timezone.now, db_index=True)
    reservation_created_at = models.DateTimeField(null=True, blank=True)
    review_deadline_at = models.DateTimeField(null=True, blank=True, db_index=True)
    original_review_deadline_at = models.DateTimeField(null=True, blank=True)
    extension_count = models.PositiveSmallIntegerField(default=0)
    extension_granted_at = models.DateTimeField(null=True, blank=True)
    extended_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="registration_extensions",
    )
    extension_reason = models.CharField(max_length=500, blank=True, default="")
    expiry_warning_sent_at = models.DateTimeField(null=True, blank=True)

    verification_status = models.CharField(
        max_length=32,
        choices=VerificationStatus.choices,
        default=VerificationStatus.UNVERIFIED,
    )
    verified_at = models.DateTimeField(null=True, blank=True)
    information_requested_at = models.DateTimeField(null=True, blank=True)
    information_request_message = models.TextField(blank=True, default="")

    decision = models.CharField(max_length=16, choices=Decision.choices, null=True, blank=True)
    decision_reason = models.CharField(max_length=500, blank=True, default="")
    decided_at = models.DateTimeField(null=True, blank=True)
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="registration_decisions",
    )

    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancelled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="registration_cancellations",
    )
    cancellation_reason = models.CharField(max_length=500, blank=True, default="")

    capacity_released = models.BooleanField(default=False)
    released_at = models.DateTimeField(null=True, blank=True)
    release_reason = models.CharField(max_length=40, blank=True, default="")

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-submitted_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["event", "user"],
                condition=Q(status__in=["SUBMITTED", "SLOT_RESERVED", "UNDER_REVIEW", "APPROVED"]),
                name="uniq_active_registration_event_user",
            ),
            models.UniqueConstraint(
                fields=["event", "university", "registration_number_normalized"],
                condition=Q(status__in=["SUBMITTED", "SLOT_RESERVED", "UNDER_REVIEW", "APPROVED"])
                & ~Q(registration_number_normalized=""),
                name="uniq_active_competitor_number_per_event_university",
            ),
            models.CheckConstraint(
                condition=Q(extension_count__gte=0),
                name="registration_extension_non_negative",
            ),
        ]
        indexes = [
            models.Index(fields=["event", "status", "submitted_at"]),
            models.Index(fields=["event", "university", "audience", "status"]),
            models.Index(fields=["status", "review_deadline_at"]),
        ]

    def __str__(self):
        return f"{self.event_id}:{self.user_id}:{self.status}"

    @property
    def holds_slot(self) -> bool:
        return self.status in HOLDING_STATUSES


class RegistrationTransition(models.Model):
    registration = models.ForeignKey(Registration, on_delete=models.CASCADE, related_name="transitions")
    from_status = models.CharField(max_length=24, blank=True, default="")
    to_status = models.CharField(max_length=24, choices=RegistrationStatus.choices)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="registration_transitions",
    )
    reason = models.CharField(max_length=500, blank=True, default="")
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["id"]


class RegistrationVerification(models.Model):
    class VerificationType(models.TextChoices):
        DOCUMENT = "DOCUMENT", "Document"
        IDENTITY = "IDENTITY", "Identity"
        UNIVERSITY_ENROLMENT = "UNIVERSITY_ENROLMENT", "University enrolment"

    class Outcome(models.TextChoices):
        PASSED = "PASSED", "Passed"
        FAILED = "FAILED", "Failed"
        MORE_INFORMATION_REQUESTED = "MORE_INFORMATION_REQUESTED", "More information requested"

    registration = models.ForeignKey(Registration, on_delete=models.CASCADE, related_name="verifications")
    verification_type = models.CharField(max_length=24, choices=VerificationType.choices)
    outcome = models.CharField(max_length=32, choices=Outcome.choices)
    notes = models.TextField(blank=True, default="")
    verifier = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="registration_verifications",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
