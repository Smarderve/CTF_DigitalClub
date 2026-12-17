from django.conf import settings
from django.db import models


class Notification(models.Model):
    """In-app notification. Email delivery can be added behind the service later."""

    class Kind(models.TextChoices):
        APPLICATION_RECEIVED = "APPLICATION_RECEIVED", "Application received"
        RESERVATION_CREATED = "RESERVATION_CREATED", "Reservation created"
        VERIFICATION_COMPLETED = "VERIFICATION_COMPLETED", "Verification completed"
        MORE_INFORMATION_REQUESTED = "MORE_INFORMATION_REQUESTED", "More information requested"
        APPLICATION_APPROVED = "APPLICATION_APPROVED", "Application approved"
        APPLICATION_REJECTED = "APPLICATION_REJECTED", "Application rejected"
        RESERVATION_EXPIRING = "RESERVATION_EXPIRING", "Reservation expiring"
        RESERVATION_EXPIRED = "RESERVATION_EXPIRED", "Reservation expired"
        RESERVATION_EXTENDED = "RESERVATION_EXTENDED", "Reservation extended"
        APPLICATION_CANCELLED = "APPLICATION_CANCELLED", "Application cancelled"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="notifications",
    )
    event = models.ForeignKey(
        "events.Event",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="notifications",
    )
    kind = models.CharField(max_length=40, choices=Kind.choices)
    title = models.CharField(max_length=160)
    message = models.TextField()
    data = models.JSONField(default=dict, blank=True)
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["user", "read_at"]),
            models.Index(fields=["user", "created_at"]),
        ]

    def __str__(self):
        return f"{self.kind} for {self.user_id}"
