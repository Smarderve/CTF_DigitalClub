from django.conf import settings
from django.db import models


class AuditLog(models.Model):
    class Outcome(models.TextChoices):
        SUCCESS = "SUCCESS", "Success"
        REFUSED = "REFUSED", "Refused"
        FAILED = "FAILED", "Failed"

    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="audit_entries",
    )
    action_code = models.CharField(max_length=80, db_index=True)
    target_type = models.CharField(max_length=40, blank=True, default="")
    target_id = models.CharField(max_length=64, blank=True, default="")
    event_id = models.BigIntegerField(null=True, blank=True)
    before_state = models.JSONField(null=True, blank=True)
    after_state = models.JSONField(null=True, blank=True)
    reason = models.CharField(max_length=255, blank=True, default="")
    request_id = models.CharField(max_length=64, blank=True, default="")
    ip_truncated = models.CharField(max_length=64, blank=True, default="")
    outcome = models.CharField(max_length=16, choices=Outcome.choices, default=Outcome.SUCCESS)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self):
        return f"{self.action_code} ({self.outcome})"


class RetentionHold(models.Model):
    class Category(models.TextChoices):
        ALL = "ALL", "All retention categories"
        IDENTITY_DOCUMENTS = "IDENTITY_DOCUMENTS", "Identity documents"
        REGISTRATION_IDENTITY = "REGISTRATION_IDENTITY", "Registration identity"
        SUBMISSIONS = "SUBMISSIONS", "Submissions"
        CHECKINS = "CHECKINS", "Check-ins"
        AUDIT_LOGS = "AUDIT_LOGS", "Audit logs"

    event = models.ForeignKey("events.Event", on_delete=models.CASCADE, related_name="retention_holds")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.CASCADE, related_name="retention_holds"
    )
    category = models.CharField(max_length=24, choices=Category.choices, default=Category.ALL)
    reason = models.CharField(max_length=500)
    opened_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="opened_retention_holds"
    )
    opened_at = models.DateTimeField(auto_now_add=True)
    closed_at = models.DateTimeField(null=True, blank=True)
    closed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="closed_retention_holds"
    )

    class Meta:
        ordering = ["-opened_at", "-id"]

    @property
    def active(self):
        return self.closed_at is None


class RetentionRun(models.Model):
    run_at = models.DateTimeField(auto_now_add=True)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="retention_runs"
    )
    category = models.CharField(max_length=32)
    affected_count = models.PositiveIntegerField(default=0)
    skipped_count = models.PositiveIntegerField(default=0)
    details = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-run_at", "-id"]
