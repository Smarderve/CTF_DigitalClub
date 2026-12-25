from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone


class ScoreLedger(models.Model):
    """Append-only score history. Existing rows can never be updated or deleted."""

    class EntryType(models.TextChoices):
        SOLVE = "SOLVE", "Solve"
        FIRST_BLOOD = "FIRST_BLOOD", "First blood bonus"
        ADJUSTMENT = "ADJUSTMENT", "Adjustment"
        RULE_REVALUATION = "RULE_REVALUATION", "Rule revaluation"

    event = models.ForeignKey("events.Event", on_delete=models.PROTECT, related_name="score_entries")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="score_entries")
    registration = models.ForeignKey(
        "registrations.Registration", null=True, blank=True, on_delete=models.SET_NULL, related_name="score_entries"
    )
    challenge = models.ForeignKey(
        "challenges.Challenge", null=True, blank=True, on_delete=models.PROTECT, related_name="score_entries"
    )
    submission = models.ForeignKey(
        "submissions.Submission", null=True, blank=True, on_delete=models.SET_NULL, related_name="score_entries"
    )
    entry_type = models.CharField(max_length=20, choices=EntryType.choices)
    points = models.IntegerField()
    score_after = models.IntegerField()
    scoring_context = models.JSONField(default=dict)
    reason = models.CharField(max_length=500, blank=True, default="")
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="score_actions"
    )
    unique_key = models.CharField(max_length=100, null=True, blank=True, unique=True)
    created_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        ordering = ["created_at", "id"]
        indexes = [models.Index(fields=["event", "user"]), models.Index(fields=["event", "created_at"])]

    def save(self, *args, **kwargs):
        if self.pk is not None:
            raise RuntimeError("Score ledger entries are immutable.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise RuntimeError("Score ledger entries cannot be deleted.")


class ScoreAdjustment(models.Model):
    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending approval"
        APPROVED = "APPROVED", "Approved"
        REJECTED = "REJECTED", "Rejected"

    event = models.ForeignKey("events.Event", on_delete=models.PROTECT, related_name="score_adjustments")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="score_adjustments")
    points = models.IntegerField()
    reason = models.CharField(max_length=500)
    requires_dual_approval = models.BooleanField(default=False)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING)
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="requested_score_adjustments"
    )
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="approved_score_adjustments"
    )
    approved_at = models.DateTimeField(null=True, blank=True)
    ledger_entry = models.OneToOneField(
        ScoreLedger, null=True, blank=True, on_delete=models.PROTECT, related_name="adjustment"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.CheckConstraint(condition=~Q(points=0), name="score_adjustment_non_zero"),
            models.CheckConstraint(
                condition=~Q(status="APPROVED") | Q(approved_by__isnull=False),
                name="score_adjustment_approved_has_approver",
            ),
        ]
