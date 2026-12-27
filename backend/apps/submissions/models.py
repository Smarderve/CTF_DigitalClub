from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone


class Submission(models.Model):
    class Result(models.TextChoices):
        CORRECT = "CORRECT", "Correct"
        INCORRECT = "INCORRECT", "Incorrect"
        DUPLICATE = "DUPLICATE", "Already solved"
        NOT_ACCEPTED = "NOT_ACCEPTED", "Not accepted"

    event = models.ForeignKey("events.Event", on_delete=models.PROTECT, related_name="submissions")
    challenge = models.ForeignKey("challenges.Challenge", on_delete=models.PROTECT, related_name="submissions")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="submissions")
    registration = models.ForeignKey(
        "registrations.Registration", null=True, blank=True, on_delete=models.SET_NULL, related_name="submissions"
    )
    attempt_hash = models.CharField(max_length=64)
    result = models.CharField(max_length=16, choices=Result.choices)
    points_awarded = models.PositiveIntegerField(default=0)
    ip_truncated = models.CharField(max_length=64, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["user", "created_at"]),
            models.Index(fields=["event", "created_at"]),
            models.Index(fields=["challenge", "result"]),
        ]


class Solve(models.Model):
    event = models.ForeignKey("events.Event", on_delete=models.PROTECT, related_name="solves")
    challenge = models.ForeignKey("challenges.Challenge", on_delete=models.PROTECT, related_name="solves")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="solves")
    registration = models.ForeignKey(
        "registrations.Registration", null=True, blank=True, on_delete=models.SET_NULL, related_name="solves"
    )
    awarded_points = models.PositiveIntegerField()
    scoring_mode = models.CharField(max_length=12)
    scoring_context = models.JSONField(default=dict)
    is_first_blood = models.BooleanField(default=False)
    started_at = models.DateTimeField(null=True, blank=True)
    time_spent_seconds = models.PositiveIntegerField(null=True, blank=True)
    solved_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        ordering = ["solved_at", "id"]
        constraints = [
            models.UniqueConstraint(fields=["challenge", "user"], name="uniq_solve_challenge_user"),
            models.UniqueConstraint(
                fields=["challenge"], condition=Q(is_first_blood=True), name="uniq_first_blood_per_challenge"
            ),
        ]
        indexes = [models.Index(fields=["event", "user"]), models.Index(fields=["event", "solved_at"])]
