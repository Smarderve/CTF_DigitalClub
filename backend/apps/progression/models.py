from django.conf import settings
from django.db import models
from django.db.models import Q


class ProgressAward(models.Model):
    """Append-only progression XP ledger, independent from ``ScoreLedger``.

    Challenge solve awards carry the solve and the difficulty recorded at solve
    time. Authorised administrative corrections carry no challenge or solve and
    must record the administrator who made them.
    """

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="progress_awards",
    )
    event = models.ForeignKey(
        "events.Event",
        on_delete=models.PROTECT,
        related_name="progress_awards",
    )
    challenge = models.ForeignKey(
        "challenges.Challenge",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="progress_awards",
    )
    solve = models.OneToOneField(
        "submissions.Solve",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="progress_award",
    )
    xp_awarded = models.IntegerField()
    difficulty_at_solve = models.CharField(max_length=12, blank=True, default="")
    reason = models.CharField(max_length=255)
    awarded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="awarded_progress_corrections",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["user", "challenge"],
                condition=Q(challenge__isnull=False),
                name="uniq_progress_award_user_challenge",
            ),
            models.CheckConstraint(
                condition=~Q(xp_awarded=0),
                name="progress_award_non_zero",
            ),
            models.CheckConstraint(
                condition=Q(solve__isnull=True) | Q(xp_awarded__gt=0),
                name="progress_award_solve_positive",
            ),
            models.CheckConstraint(
                condition=Q(challenge__isnull=True) | Q(solve__isnull=False),
                name="progress_award_challenge_has_solve",
            ),
        ]
        indexes = [
            models.Index(fields=["event", "user", "created_at"]),
            models.Index(fields=["event", "challenge"]),
        ]

    def __str__(self):
        return f"{self.user_id}:{self.event_id}:{self.xp_awarded} XP"

    def save(self, *args, **kwargs):
        if self.pk is not None:
            raise RuntimeError("Progression awards are append-only and cannot be changed.")
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise RuntimeError("Progression awards are append-only and cannot be deleted.")
