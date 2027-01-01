from django.conf import settings
from django.db import models


class Notification(models.Model):
    """Per-recipient notification delivery and read state.

    Shared announcement content is stored once on ``announcements.Announcement``
    and referenced through ``announcement``. Personal notifications (for example
    registration updates) keep their content inline because they have one recipient.
    """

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
        ANNOUNCEMENT = "ANNOUNCEMENT", "Announcement"
        CHALLENGES = "CHALLENGES", "Challenges"
        COMPETITION = "COMPETITION", "Competition"
        LEADERBOARD = "LEADERBOARD", "Leaderboard"
        CERTIFICATES = "CERTIFICATES", "Certificates"
        ACCOUNT = "ACCOUNT", "Account"
        SECURITY = "SECURITY", "Security"
        PROGRESSION_LEVEL_UP = "PROGRESSION_LEVEL_UP", "Progression level up"
        PROGRESSION_TIER_UP = "PROGRESSION_TIER_UP", "Progression tier up"
        ACHIEVEMENT_UNLOCKED = "ACHIEVEMENT_UNLOCKED", "Achievement unlocked"
        FIRST_BLOOD = "FIRST_BLOOD", "First Blood"
        FIRST_BLOOD_ANNOUNCEMENT = "FIRST_BLOOD_ANNOUNCEMENT", "First Blood announcement"
        CHALLENGE_SOLVED = "CHALLENGE_SOLVED", "Challenge solved"
        SOLVE_MILESTONE = "SOLVE_MILESTONE", "Solve milestone"

    class Category(models.TextChoices):
        CHALLENGES = "CHALLENGES", "Challenges"
        COMPETITION = "COMPETITION", "Competition"
        ANNOUNCEMENT = "ANNOUNCEMENT", "Announcement"
        LEADERBOARD = "LEADERBOARD", "Leaderboard"
        CERTIFICATES = "CERTIFICATES", "Certificates"
        ACCOUNT = "ACCOUNT", "Account"
        SECURITY = "SECURITY", "Security"
        PROGRESSION = "PROGRESSION", "Progression"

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
    announcement = models.ForeignKey(
        "announcements.Announcement",
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="deliveries",
    )
    kind = models.CharField(max_length=40, choices=Kind.choices)
    category = models.CharField(max_length=20, choices=Category.choices, default=Category.ACCOUNT, db_index=True)
    title = models.CharField(max_length=180, blank=True, default="")
    message = models.TextField(blank=True, default="")
    data = models.JSONField(default=dict, blank=True)
    dedupe_key = models.CharField(max_length=200, null=True, blank=True, unique=True)
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["user", "announcement"],
                condition=models.Q(announcement__isnull=False),
                name="uniq_notification_user_announcement",
            )
        ]
        indexes = [
            models.Index(fields=["user", "read_at"]),
            models.Index(fields=["user", "created_at"]),
            models.Index(fields=["user", "category", "read_at"]),
            models.Index(fields=["announcement", "read_at"]),
        ]

    def __str__(self):
        return f"{self.kind} for {self.user_id}"


class NotificationPreference(models.Model):
    """Participant notification preferences persisted on the server."""

    ESSENTIAL_CATEGORIES = {
        Notification.Category.ACCOUNT,
        Notification.Category.SECURITY,
        Notification.Category.COMPETITION,
    }

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="notification_preference",
    )
    class SoundTone(models.TextChoices):
        CHIME = "CHIME", "Classic chime"
        SOFT = "SOFT", "Soft pulse"
        BELL = "BELL", "Clear bell"

    DEFAULT_SOUND_TONE = SoundTone.CHIME

    sound_enabled = models.BooleanField(default=True)
    sound_tone = models.CharField(
        max_length=16,
        choices=SoundTone.choices,
        default=DEFAULT_SOUND_TONE,
    )
    in_app_enabled = models.BooleanField(default=True)
    disabled_categories = models.JSONField(default=list, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Notification preferences for {self.user_id}"
